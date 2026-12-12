import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { CATEGORY_LABEL, ExpenseCategory, ExpenseItem } from '../common/types';
import { escapeRe, DirectoryService } from '../core/directory.service';
import { LedgerService } from '../core/ledger.service';
import { MediaService } from '../core/media.service';
import { MessagingService } from '../core/messaging.service';
import { istDateLabel, istDateKey, inr } from '../common/util';
import { Alert, Media, User } from '../schemas';

/**
 * Silent checks that only the owner sees: recycled parchi photos, re-used UTRs and
 * abnormal rate jumps. They never block the supervisor's entry.
 */
@Injectable()
export class GuardService {
  private readonly log = new Logger(GuardService.name);

  constructor(
    @InjectModel('Alert') private readonly alerts: Model<Alert>,
    private readonly media: MediaService,
    private readonly ledger: LedgerService,
    private readonly dir: DirectoryService,
    private readonly messaging: MessagingService,
  ) {}

  /**
   * Private alert to the owner. With photos or a ledger entry in refs it carries the
   * fraud-shield buttons: [View Both Photos] [Approve Anyway] [Entry Hatao].
   */
  async alertOwner(companyId: Types.ObjectId, kind: Alert['kind'], message: string, refs?: any) {
    const alert = await this.alerts.create({ companyId, kind, message, refs, status: 'OPEN' });
    const owner = await this.dir.owner(companyId);
    if (!owner) return alert;
    const buttons = alertButtons(alert);
    await this.messaging.sendProactive(
      owner.phone,
      buttons.length ? { kind: 'buttons', text: message, buttons } : { kind: 'text', text: message },
      { kind: 'template', name: 'octo_owner_alert', language: 'hi', params: [message], preview: message, buttons: buttons.length ? templateButtons(alert) : undefined },
      { alert: kind, alertId: String(alert._id) },
    );
    return alert;
  }

  async alert(id: string) {
    return Types.ObjectId.isValid(id) ? this.alerts.findById(id).lean() : null;
  }

  /** [Approve Anyway]: the owner has looked; the entry stays and the flag is cleared. */
  async approve(id: string, by: User) {
    const a = await this.alerts.findOneAndUpdate({ _id: id, companyId: by.companyId }, { $set: { status: 'APPROVED', resolvedAt: new Date() } }, { new: true }).lean();
    if (a?.refs?.groupId) await this.ledger.entries.updateMany({ groupId: a.refs.groupId }, { $pull: { flags: { $in: ['DUPLICATE_IMAGE', 'RATE_SPIKE'] } } });
    return a;
  }

  /** [Entry Hatao]: reverse the flagged ledger entry. */
  async reject(id: string, by: User) {
    const a = await this.alerts.findOneAndUpdate({ _id: id, companyId: by.companyId }, { $set: { status: 'REJECTED', resolvedAt: new Date() } }, { new: true }).lean();
    if (a?.refs?.groupId) await this.ledger.reverseGroup(a.refs.groupId, `Fraud shield: ${a.kind}`);
    return a;
  }

  /** Returns true if the image looks like one already submitted. */
  async checkDuplicateImage(m: Media, by: User, amount?: number, ref: { groupId?: string; receiptId?: string } = {}): Promise<boolean> {
    const twin = await this.media.findLookalike(m, ['PARCHI', 'UPI_SCREENSHOT', 'CHALLAN']);
    if (!twin) return false;
    if (ref.groupId) await this.ledger.entries.updateMany({ groupId: ref.groupId }, { $addToSet: { flags: 'DUPLICATE_IMAGE' } });
    const when = istDateLabel(istDateKey(new Date(twin.createdAt)));
    await this.alertOwner(
      m.companyId!,
      'DUPLICATE_BILL',
      `🕵️ *Duplicate parchi?* ${by.name} ne abhi jo photo bheji${amount ? ` (${inr(amount)})` : ''} vo ${when} ki ek purani photo jaisi hai. Entry save hai — dono photo dekh kar faisla karein.`,
      { mediaId: m._id, twinId: twin._id, mediaIds: [twin._id, m._id], ...ref },
    );
    return true;
  }

  /** Flags items whose unit rate is >25% above the recent average for the same item. */
  async checkRateSpike(companyId: Types.ObjectId, groupId: string, items: ExpenseItem[], siteName: string) {
    for (const it of items) {
      if (!it.qty || it.qty <= 0 || !['MATERIAL', 'FUEL'].includes(it.category)) continue;
      const key = it.item.split(' ')[0];
      if (!key || key.length < 3) continue;
      const past = await this.ledger.pastUnitRate(companyId, it.category, new RegExp(escapeRe(key), 'i'), groupId);
      if (!past) continue;
      const rate = it.amount / it.qty;
      if (rate > past.avg * 1.25) {
        await this.alertOwner(
          companyId,
          'RATE_SPIKE',
          `📈 *Rate check:* ${siteName} par ${it.item} ${inr(rate)}/${it.unit ?? 'unit'} laga, pichhle ${past.n} entries ka average ${inr(past.avg)} hai (+${Math.round((rate / past.avg - 1) * 100)}%). ${CATEGORY_LABEL[it.category as ExpenseCategory]}`,
          { groupId },
        );
        await this.ledger.entries.updateMany({ groupId }, { $addToSet: { flags: 'RATE_SPIKE' } });
      }
    }
  }
}

export function alertButtons(a: Pick<Alert, '_id' | 'refs'>) {
  const id = String(a._id);
  const b: { id: string; title: string }[] = [];
  if ((a.refs?.mediaIds ?? []).filter(Boolean).length >= 2) b.push({ id: `fraud_view:${id}`, title: '🖼️ View Both Photos' });
  if (a.refs?.groupId || b.length) b.push({ id: `fraud_ok:${id}`, title: '✅ Approve Anyway' });
  if (a.refs?.groupId) b.push({ id: `fraud_undo:${id}`, title: '🗑️ Entry Hatao' });
  return b;
}

/** The approved template always has all three quick replies. */
function templateButtons(a: Pick<Alert, '_id'>) {
  const id = String(a._id);
  return [
    { id: `fraud_view:${id}`, title: '🖼️ View Both Photos' },
    { id: `fraud_ok:${id}`, title: '✅ Approve Anyway' },
    { id: `fraud_undo:${id}`, title: '🗑️ Entry Hatao' },
  ];
}

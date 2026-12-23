import { Injectable, Logger } from '@nestjs/common';
import { Types } from 'mongoose';
import { DEFAULT_LANG, Lang, langOf } from '../common/i18n';
import { CATEGORY_LABEL, ExpenseCategory, ExpenseItem } from '../common/types';
import { escapeRe, DirectoryService } from '../core/directory.service';
import { LedgerService } from '../core/ledger.service';
import { MediaService } from '../core/media.service';
import { MessagingService } from '../core/messaging.service';
import { istDateLabel, istDateKey, inr } from '../common/util';
import { Alert, Media, User } from '../schemas';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { Turn } from './turn';
import { AlertRepository, CompanyRepository } from '../repositories';
import { GUARD } from './text/guard.text';
import { GuardService } from './guard.service';

/**
 * Silent checks that only the owner sees: recycled parchi photos, re-used UTRs and
 * abnormal rate jumps. They never block the supervisor's entry.
 */
@Injectable()
export class GuardServiceImpl implements GuardService, FlowHandler {
  private readonly log = new Logger(GuardService.name);

  constructor(
    private readonly alerts: AlertRepository,
    private readonly media: MediaService,
    private readonly ledger: LedgerService,
    private readonly dir: DirectoryService,
    private readonly messaging: MessagingService,
    private readonly companyRepo: CompanyRepository,
  ) {}

  routes(): FlowRoutes {
    return {
      buttons: {
        fraud_view: (t, [alert]) => this.showPhotos(t, alert),
        fraud_ok: async (t, [alert]) => {
          if (t.user.role !== 'OWNER') return t.reply(GUARD(t).ownerOnly);
          const al = await this.approve(alert, t.user);
          return t.reply(al ? GUARD(t).approved : GUARD(t).notFound);
        },
        fraud_undo: async (t, [alert]) => {
          if (t.user.role !== 'OWNER') return t.reply(GUARD(t).ownerOnly);
          const al = await this.reject(alert, t.user);
          return t.reply(al ? GUARD(t).removed : GUARD(t).notFound);
        },
      },
    };
  }

  /** [View Both Photos]: the old and the new photo, side by side in the chat. */
  private async showPhotos(turn: Turn, alertId: string) {
    const t = GUARD(turn);
    if (turn.user.role !== 'OWNER') return turn.reply(t.ownerOnly);
    const al = await this.alert(alertId, turn.company._id);
    if (!al) return turn.reply(t.notFound);
    const ids: string[] = (al.refs?.mediaIds ?? []).filter(Boolean).map(String);
    const labels = [t.oldPhoto, t.newPhoto];
    for (const [i, mid] of ids.slice(0, 2).entries()) {
      const m = await this.media.get(mid);
      if (m) await turn.reply({ kind: 'image', mediaId: String(m._id), caption: `${labels[i]} · ${istDateKey(new Date(m.createdAt))}` });
    }
    const buttons = [{ id: `fraud_ok:${alertId}`, title: t.approveAnyway }];
    if (al.refs?.groupId) buttons.push({ id: `fraud_undo:${alertId}`, title: t.removeEntry });
    return turn.reply({
      kind: 'buttons',
      text: al.status && al.status !== 'OPEN' ? t.alreadyDecided(al.status === 'APPROVED') : t.decide,
      buttons,
    });
  }

  /**
   * Private alert to the owner. With photos or a ledger entry in refs it carries the
   * fraud-shield buttons: [View Both Photos] [Approve Anyway] [Entry Hatao].
   */
  async alertOwner(companyId: Types.ObjectId, kind: Alert['kind'], message: string, refs?: any) {
    return this.alertOwnerIn(companyId, kind, () => message, refs);
  }

  /** alertOwner with the text in the owner's language; the stored alert keeps the Hinglish text. */
  private async alertOwnerIn(companyId: Types.ObjectId, kind: Alert['kind'], text: (lang: Lang) => string, refs?: any) {
    const alert = await this.alerts.create({ companyId, kind, message: text('hinglish'), refs, status: 'OPEN' });
    const owner = await this.dir.owner(companyId);
    this.log.warn(`alert: RAISED - kind: ${kind} - alert: ${alert._id} - company: ${companyId}${owner ? '' : ' - no owner to tell'}`);
    if (!owner) return alert;
    const lang = langOf(owner, await this.companyRepo.byId(companyId));
    const message = text(lang);
    const buttons = alertButtons(alert, lang);
    await this.messaging.sendProactive(
      owner.phone,
      buttons.length ? { kind: 'buttons', text: message, buttons } : { kind: 'text', text: message },
      {
        kind: 'template',
        name: 'octo_owner_alert',
        language: 'hi',
        params: [message],
        preview: message,
        buttons: buttons.length ? templateButtons(alert) : undefined,
      },
      { alert: kind, alertId: String(alert._id) },
    );
    return alert;
  }

  async alert(id: string, companyId: Types.ObjectId) {
    return Types.ObjectId.isValid(id) ? this.alerts.inCompany(companyId, id) : null;
  }

  /** [Approve Anyway]: the owner has looked; the entry stays and the flag is cleared. */
  async approve(id: string, by: User) {
    const a = await this.alerts.resolve(by.companyId, id, 'APPROVED');
    this.log.log(`alert: APPROVED - alert: ${id} - by: ${by.name}${a ? '' : ' - not found'}`);
    if (a?.refs?.groupId) await this.ledger.unflagGroup(a.companyId, a.refs.groupId, ['DUPLICATE_IMAGE', 'RATE_SPIKE']);
    return a;
  }

  /** [Entry Hatao]: reverse the flagged ledger entry. */
  async reject(id: string, by: User) {
    const a = await this.alerts.resolve(by.companyId, id, 'REJECTED');
    this.log.log(`alert: REJECTED - alert: ${id} - by: ${by.name}${a ? ' - entry reversed' : ' - not found'}`);
    if (a?.refs?.groupId) await this.ledger.reverseGroup(a.companyId, a.refs.groupId, `Fraud shield: ${a.kind}`);
    return a;
  }

  /** Returns true if the image looks like one already submitted. */
  async checkDuplicateImage(m: Media, by: User, amount?: number, ref: { groupId?: string; receiptId?: string } = {}): Promise<boolean> {
    const twin = await this.media.findLookalike(m, ['PARCHI', 'UPI_SCREENSHOT', 'CHALLAN']);
    if (!twin) return false;
    this.log.warn(`fraud: DUPLICATE_IMAGE - media: ${m._id} - looks like: ${twin._id} - by: ${by.name}${amount ? ` - amount: ${amount}` : ''}`);
    if (ref.groupId) await this.ledger.flagGroup(by.companyId, ref.groupId, 'DUPLICATE_IMAGE');
    const when = istDateLabel(istDateKey(new Date(twin.createdAt)));
    await this.alertOwnerIn(m.companyId!, 'DUPLICATE_BILL', (lang) => GUARD(lang).duplicate(by.name, amount ? inr(amount) : '', when), {
      mediaId: m._id,
      twinId: twin._id,
      mediaIds: [twin._id, m._id],
      ...ref,
    });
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
        const pct = Math.round((rate / past.avg - 1) * 100);
        await this.alertOwnerIn(
          companyId,
          'RATE_SPIKE',
          (lang) =>
            GUARD(lang).rateSpike(siteName, it.item, inr(rate), it.unit ?? 'unit', past.n, inr(past.avg), pct, CATEGORY_LABEL[it.category as ExpenseCategory]),
          { groupId },
        );
        await this.ledger.flagGroup(companyId, groupId, 'RATE_SPIKE');
      }
    }
  }
}

export function alertButtons(a: Pick<Alert, '_id' | 'refs'>, lang: Lang = DEFAULT_LANG) {
  const id = String(a._id);
  const t = GUARD(lang);
  const b: { id: string; title: string }[] = [];
  if ((a.refs?.mediaIds ?? []).filter(Boolean).length >= 2) b.push({ id: `fraud_view:${id}`, title: t.viewBoth });
  if (a.refs?.groupId || b.length) b.push({ id: `fraud_ok:${id}`, title: t.approveAnyway });
  if (a.refs?.groupId) b.push({ id: `fraud_undo:${id}`, title: t.removeEntry });
  return b;
}

/** The approved template always has all three quick replies (in Hinglish, as approved). */
function templateButtons(a: Pick<Alert, '_id'>) {
  const id = String(a._id);
  return [
    { id: `fraud_view:${id}`, title: '🖼️ View Both Photos' },
    { id: `fraud_ok:${id}`, title: '✅ Approve Anyway' },
    { id: `fraud_undo:${id}`, title: '🗑️ Entry Hatao' },
  ];
}

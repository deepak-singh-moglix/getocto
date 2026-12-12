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

  async alertOwner(companyId: Types.ObjectId, kind: Alert['kind'], message: string, refs?: any) {
    await this.alerts.create({ companyId, kind, message, refs });
    const owner = await this.dir.owner(companyId);
    if (!owner) return;
    await this.messaging.sendProactive(
      owner.phone,
      { kind: 'text', text: message },
      { kind: 'template', name: 'octo_owner_alert', language: 'hi', params: [message], preview: message },
      { alert: kind },
    );
  }

  /** Returns true if the image looks like one already submitted. */
  async checkDuplicateImage(m: Media, by: User, amount?: number): Promise<boolean> {
    const twin = await this.media.findLookalike(m, ['PARCHI', 'UPI_SCREENSHOT', 'CHALLAN']);
    if (!twin) return false;
    const when = istDateLabel(istDateKey(new Date(twin.createdAt)));
    await this.alertOwner(
      m.companyId!,
      'DUPLICATE_BILL',
      `🕵️ *Duplicate parchi?* ${by.name} ne abhi jo photo bheji${amount ? ` (${inr(amount)})` : ''} vo ${when} ki ek purani photo jaisi hai. Entry save hai, bas check kar lein.`,
      { mediaId: m._id, twinId: twin._id },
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
      }
    }
  }
}

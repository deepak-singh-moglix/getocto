import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { RemovedEntry } from '@octo/shared';
import { CATEGORY_LABEL, ExpenseCategory } from '../common/types';
import { LedgerService } from '../core/ledger.service';
import { LedgerEntryRepository, UserRepository } from '../repositories';
import { DashboardService } from './dashboard.service';
import { PortalLedgerService } from './portal-ledger.service';
import { Range } from './portal.service';

const idStr = (v: unknown) => String(v);
const label = (c?: string | null) => (c ? (CATEGORY_LABEL[c as ExpenseCategory] ?? c) : 'Other');

@Injectable()
export class PortalLedgerServiceImpl implements PortalLedgerService {
  private readonly log = new Logger('PortalLedger');

  constructor(
    private readonly dash: DashboardService,
    private readonly entries: LedgerEntryRepository,
    private readonly userRepo: UserRepository,
    private readonly ledger: LedgerService,
  ) {}

  async rows(phone: string, r: Range, siteId?: string) {
    const { user, company, sites } = await this.dash.user(phone);
    const ids = siteId ? sites.filter((s) => idStr(s.id) === siteId).map((s) => s.id) : sites.map((s) => s.id);
    if (siteId && !ids.length) throw new NotFoundException('Site not found');
    const mine = user.role !== 'OWNER' ? { madeOrHeldBy: user.id } : {};
    const [rows, people] = await Promise.all([
      this.entries.search(company.id, { siteIds: ids, from: r.start, to: r.end, ...mine }, { limit: 5000 }),
      this.userRepo.ofCompany(company.id),
    ]);
    const who = (id: unknown) => people.find((p) => idStr(p.id) === idStr(id))?.name ?? '';
    const siteName = (id: unknown) => sites.find((s) => idStr(s.id) === idStr(id))?.name ?? '';
    return rows.map((e) => ({
      id: idStr(e.id),
      groupId: e.groupId ? idStr(e.groupId) : null,
      at: e.occurredAt,
      site: siteName(e.siteId),
      kind: e.kind,
      mode: e.mode,
      category: e.kind === 'IMPREST' ? 'Cash given' : label(e.category),
      item: e.kind === 'IMPREST' ? `Imprest to ${who(e.holderId)}` : (e.item ?? ''),
      qty: e.qty,
      unit: e.unit,
      amount: e.amount,
      paidTo: e.paidTo,
      holder: who(e.holderId),
      by: who(e.createdBy),
      mediaId: e.mediaIds[0] ? idStr(e.mediaIds[0]) : null,
      personal: e.category === 'PERSONAL',
    }));
  }

  async remove(phone: string, groupId: string, reason: string): Promise<RemovedEntry> {
    const { user, company, sites } = await this.dash.user(phone);
    if (user.role !== 'OWNER') throw new ForbiddenException('Only the owner can remove an entry');
    const why = String(reason ?? '').trim();
    if (why.length < 3) throw new BadRequestException('Say why it is removed (at least 3 letters)');
    const group = typeof groupId === 'string' && groupId ? await this.ledger.group(company.id, groupId) : [];
    // Only entries on the owner's own sites (the group lookup is already company-scoped).
    if (!group.length || !group.every((e) => !e.siteId || sites.some((s) => idStr(s.id) === idStr(e.siteId)))) throw new NotFoundException('Entry not found');
    const live = group.filter((e) => e.status === 'ACTIVE');
    if (!live.length) throw new NotFoundException('This entry was already removed');
    const lines = await this.ledger.reverseGroup(company.id, groupId, `Owner portal: ${why.slice(0, 200)}`);
    const amount = live.reduce((s, e) => s + e.amount, 0);
    this.log.log(`entry: REMOVED - group: ${groupId} - lines: ${lines} - amount: ${amount} - by: ${user.name}`);
    return { groupId, lines, amount };
  }
}

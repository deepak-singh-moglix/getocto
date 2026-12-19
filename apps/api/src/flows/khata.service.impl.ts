import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthService } from '../auth/auth.service';
import { fuzzyPick, itemsText, normName, publicUrl } from '../common/util';
import { DirectoryService, escapeRe } from '../core/directory.service';
import { Dealer } from '../schemas';
import {
  CompanyRepository,
  DealerRepository,
  LedgerEntryRepository,
  MaterialReceiptRepository,
  PayeeRepository,
  SiteRepository,
  UpiPaymentRepository,
} from '../repositories';
import { Khata, KhataRow, KhataService } from './khata.service';

@Injectable()
export class KhataServiceImpl implements KhataService {
  constructor(
    private readonly siteRepo: SiteRepository,
    private readonly dealerRepo: DealerRepository,
    private readonly companyRepo: CompanyRepository,
    private readonly dir: DirectoryService,
    private readonly auth: AuthService,
    private readonly receipts: MaterialReceiptRepository,
    private readonly entries: LedgerEntryRepository,
    private readonly payments: UpiPaymentRepository,
    private readonly payees: PayeeRepository,
  ) {}

  async findDealer(companyId: Types.ObjectId, name: string | null | undefined) {
    if (!name) return null;
    const dealers = await this.dir.companyDealers(companyId);
    return fuzzyPick(name, dealers, (d) => [d.name]) ?? null;
  }

  async build(dealer: Dealer): Promise<Khata> {
    const companyId = dealer.companyId;
    const company = await this.companyRepo.byId(companyId);
    const sites = await this.siteRepo.ofCompany(companyId);
    const siteName = (id: any) => sites.find((s) => String(s._id) === String(id))?.name;
    const first =
      normName(dealer.name)
        .split(' ')
        .filter((w) => w.length >= 3)[0] ?? normName(dealer.name);
    const re = new RegExp(`(^|[^a-z])${escapeRe(first)}`, 'i');

    const receipts = await this.receipts.ofDealer(companyId, dealer._id, re);
    const verified = receipts.filter((r) => r.status === 'VERIFIED');

    const payeeIds = await this.payees.idsNamed(companyId, re);
    const upiPaymentIds = await this.payments.idsPaidTo(companyId, { name: re, payeeIds });
    const money = await this.entries.search(companyId, { kind: 'EXPENSE', naming: { re, upiPaymentIds } });
    const byGroup = new Map<string, { at: Date; amount: number; mode: string; site?: string }>();
    for (const e of money) {
      const g = byGroup.get(e.groupId);
      if (g) g.amount += e.amount;
      else byGroup.set(e.groupId, { at: e.occurredAt, amount: e.amount, mode: e.mode, site: siteName(e.siteId) });
    }

    const raw: Omit<KhataRow, 'balance'>[] = [
      ...verified.map((r) => ({
        at: r.verifiedAt ?? r.createdAt,
        kind: 'BILL' as const,
        what: itemsText(r) + (r.challanNumber ? ` (Ch ${r.challanNumber})` : ''),
        site: siteName(r.siteId),
        bill: r.amount ?? null,
        paid: 0,
      })),
      ...[...byGroup.values()].map((p) => ({
        at: p.at,
        kind: 'PAYMENT' as const,
        what: p.mode === 'UPI' ? 'UPI payment' : 'Cash payment',
        site: p.site,
        bill: null,
        paid: p.amount,
      })),
    ].sort((a, b) => a.at.getTime() - b.at.getTime());

    let bal = 0;
    const rows = raw.map((r) => {
      bal += (r.bill ?? 0) - r.paid;
      return { ...r, balance: bal };
    });
    const billed = rows.reduce((a, r) => a + (r.bill ?? 0), 0);
    const paid = rows.reduce((a, r) => a + r.paid, 0);
    return {
      dealer: { id: String(dealer._id), name: dealer.name, phone: dealer.phone },
      company: company?.name ?? '',
      rows,
      billed,
      paid,
      due: billed - paid,
      unpriced: verified.filter((r) => r.amount == null).length,
      pending: receipts.filter((r) => r.status === 'PENDING_DEALER' || r.status === 'AWAITING_DEALER_PHONE').length,
    };
  }

  link(dealerId: string) {
    return `${publicUrl()}/k/${this.auth.signLink({ k: 'khata', d: dealerId }, 24 * 30)}`;
  }

  async forLink(token: string): Promise<Khata | null> {
    const d = this.auth.verifyLink<{ k: string; d: string }>(token);
    if (!d || d.k !== 'khata' || !Types.ObjectId.isValid(d.d)) return null;
    // The signed link names the dealer; whose company it is comes from the dealer itself.
    const dealer = await this.dealerRepo.byIdAnyCompany(d.d);
    return dealer ? this.build(dealer) : null;
  }
}

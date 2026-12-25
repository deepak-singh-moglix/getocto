import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { InvoicePartyView, InvoiceShareInput, InvoiceShareRow } from '@octo/shared';
import { randomBytes } from 'crypto';
import { Types } from 'mongoose';
import { normalizePhone, publicUrl } from '../common/util';
import { Wire } from '../common/wire';
import { DirectoryService } from '../core/directory.service';
import { MessagingService } from '../core/messaging.service';
import { BillingPaymentRepository, CompanyRepository, InvoiceShareRepository, PlanRepository, SubscriptionRepository } from '../repositories';
import { InvoiceParty, InvoiceShare } from '../schemas';
import { cleanGstin, financialYear, invoiceFor, invoiceNumber, invoicePdf } from './invoice.pdf';
import { InvoiceService, PdfFile } from './invoice.service';

type Ref = Types.ObjectId | string;

/** Link previews (WhatsApp, Telegram, Slack, search engines) fetch the PDF too; those are not opens. */
export const PREVIEW_BOT_RE =
  /whatsapp|facebookexternalhit|facebot|telegrambot|slackbot|twitterbot|linkedinbot|discordbot|skypeuripreview|googlebot|bingbot|bot\b|crawler|spider|preview/i;

export const shareRow = (s: InvoiceShare): Wire<InvoiceShareRow> => ({
  id: s._id,
  name: s.name,
  phone: s.phone,
  sharedAt: s.createdAt,
  opens: s.opens,
  firstOpenedAt: s.firstOpenedAt ?? null,
  lastOpenedAt: s.lastOpenedAt ?? null,
});

const fileName = (number: string) => `${number.replace(/\//g, '-')}.pdf`;

@Injectable()
export class InvoiceServiceImpl implements InvoiceService {
  private readonly log = new Logger(InvoiceService.name);

  constructor(
    private readonly payments: BillingPaymentRepository,
    private readonly shares: InvoiceShareRepository,
    private readonly plans: PlanRepository,
    private readonly subs: SubscriptionRepository,
    private readonly companies: CompanyRepository,
    private readonly dir: DirectoryService,
    private readonly messaging: MessagingService,
  ) {}

  async issue(companyId: Ref, paymentId: Ref) {
    const p = await this.payments.byId(companyId, paymentId);
    if (!p || p.status !== 'captured' || p.invoice) return p;
    const [plan, sub, company] = await Promise.all([this.plans.standard(), this.subs.ofCompany(companyId), this.companies.byId(companyId)]);
    const issuedAt = new Date(p.createdAt ?? Date.now());
    const fy = financialYear(issuedAt);
    const number = invoiceNumber(fy, await this.plans.nextInvoiceSeq(plan._id, fy));
    const seller: InvoiceParty = plan.seller?.name ? plan.seller : { name: 'OCTO', gstin: null, address: null };
    const buyer: InvoiceParty = sub?.billingDetails?.name ? sub.billingDetails : { name: company?.name ?? '', gstin: null, address: null };
    const invoice = invoiceFor({ number, issuedAt, seller, buyer, total: p.amount, gstPercent: plan.gstPercent });
    const saved = await this.payments.setInvoice(companyId, paymentId, invoice);
    this.log.log(`invoice: ${saved ? 'ISSUED' : 'ALREADY ISSUED'} - company: ${companyId} - payment: ${paymentId} - number: ${number}`);
    return saved ?? (await this.payments.byId(companyId, paymentId));
  }

  async pdf(companyId: Ref, paymentId: string): Promise<PdfFile> {
    if (!Types.ObjectId.isValid(paymentId)) throw new NotFoundException('Invoice not found');
    const p = await this.issue(companyId, paymentId);
    if (!p?.invoice) throw new NotFoundException('There is an invoice only for a paid payment.');
    return { filename: fileName(p.invoice.number), body: await invoicePdf(p.invoice, p) };
  }

  async share(companyId: Ref, paymentId: string, to: InvoiceShareInput, sharedBy: string): Promise<Wire<InvoiceShareRow>> {
    const name = String(to?.name ?? '')
      .trim()
      .slice(0, 60);
    const phone = normalizePhone(String(to?.phone ?? ''));
    if (!name) throw new BadRequestException('Whom is it for? Enter a name.');
    if (!/^91[6-9]\d{9}$/.test(phone)) throw new BadRequestException('Enter a 10-digit mobile number.');
    const { invoice } = (await this.issue(companyId, paymentId)) ?? {};
    if (!invoice) throw new NotFoundException('There is an invoice only for a paid payment.');
    const company = await this.companies.byId(companyId);
    const token = randomBytes(18).toString('base64url');
    const link = `${publicUrl()}/api/billing/i/${token}`;
    const total = `Rs. ${invoice.total.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
    const text = `📄 ${company?.name ?? 'OCTO'} shared OCTO invoice ${invoice.number} (${total}) with you:\n${link}`;
    await this.messaging.sendProactive(
      phone,
      { kind: 'text', text },
      { kind: 'template', name: 'octo_invoice_share', language: 'en', params: [company?.name ?? 'OCTO', invoice.number, link], preview: text },
      { invoice: invoice.number },
    );
    const s = await this.shares.create({
      companyId: new Types.ObjectId(String(companyId)),
      paymentId: new Types.ObjectId(paymentId),
      token,
      name,
      phone,
      sharedBy,
      opens: 0,
    });
    this.log.log(`invoice: SHARED - company: ${companyId} - number: ${invoice.number} - to: ${name}`);
    return shareRow(s.toObject());
  }

  async pdfFor(phone: string, paymentId: string) {
    return this.pdf((await this.owner(phone)).company._id, paymentId);
  }

  async shareFor(phone: string, paymentId: string, to: InvoiceShareInput) {
    const { company, user } = await this.owner(phone);
    return this.share(company._id, paymentId, to, `owner:${user._id}`);
  }

  async setDetailsFor(phone: string, d: Partial<InvoicePartyView>): Promise<Wire<InvoicePartyView>> {
    const { company } = await this.owner(phone);
    let gstin: string | null;
    try {
      gstin = cleanGstin(d?.gstin);
    } catch (e) {
      throw new BadRequestException(e.message);
    }
    const details = {
      name:
        String(d?.name ?? '')
          .trim()
          .slice(0, 100) || company.name,
      gstin,
      address:
        String(d?.address ?? '')
          .trim()
          .slice(0, 300) || null,
    };
    await this.subs.update(company._id, { billingDetails: details });
    return details;
  }

  async openShared(token: string, userAgent: string, method: string): Promise<PdfFile> {
    const s = /^[A-Za-z0-9_-]{16,64}$/.test(token ?? '') ? await this.shares.byTokenAnyCompany(token) : null;
    if (!s) throw new NotFoundException('This link is not valid.');
    const file = await this.pdf(s.companyId, String(s.paymentId));
    if (method === 'GET' && !PREVIEW_BOT_RE.test(userAgent ?? '')) {
      const at = new Date();
      await this.shares.countOpen(s.companyId, s._id, at);
      await this.shares.markFirstOpen(s.companyId, s._id, at);
    }
    return file;
  }

  private async owner(phone: string) {
    const actor = await this.dir.resolve(phone);
    if (actor.kind !== 'user' || actor.user.role !== 'OWNER') throw new ForbiddenException('Only the owner manages invoices.');
    return actor;
  }
}

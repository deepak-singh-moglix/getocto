import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { InvoicePartyView, InvoiceShareInput, InvoiceShareRow } from '@octo/shared';
import { Types } from 'mongoose';
import { Wire } from '../common/wire';
import { DirectoryService } from '../core/directory.service';
import { langOf } from '../common/i18n';
import { MediaService } from '../core/media.service';
import { MessagingService } from '../core/messaging.service';
import { BILLING } from '../flows/text/billing.text';
import { cleanRecipient, PdfFile, SharingService } from '../core/sharing.service';
import { BillingPaymentRepository, CompanyRepository, PlanRepository, SubscriptionRepository } from '../repositories';
import { InvoiceParty } from '../schemas';
import { cleanGstin, financialYear, invoiceFor, invoiceNumber, invoicePdf } from './invoice.pdf';
import { InvoiceService } from './invoice.service';

type Ref = Types.ObjectId | string;

const fileName = (number: string) => `${number.replace(/\//g, '-')}.pdf`;

@Injectable()
export class InvoiceServiceImpl implements InvoiceService {
  private readonly log = new Logger(InvoiceService.name);

  constructor(
    private readonly payments: BillingPaymentRepository,
    private readonly plans: PlanRepository,
    private readonly subs: SubscriptionRepository,
    private readonly companies: CompanyRepository,
    private readonly dir: DirectoryService,
    private readonly media: MediaService,
    private readonly sharing: SharingService,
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

  async notifyPaid(companyId: Ref, paymentId: Ref) {
    // Sent once: with the invoice, at the moment it is issued (a repeated event finds it issued).
    if ((await this.payments.byId(companyId, paymentId))?.invoice) return;
    const p = await this.issue(companyId, paymentId);
    const owner = await this.dir.owner(new Types.ObjectId(String(companyId)));
    if (!p?.invoice || !owner) return;
    const f = await this.pdf(companyId, String(paymentId));
    const m = await this.media.save({
      buffer: f.body,
      mimeType: 'application/pdf',
      filename: f.filename,
      phone: owner.phone,
      companyId: new Types.ObjectId(String(companyId)),
      kind: 'INVOICE',
    });
    const company = await this.companies.byId(companyId);
    const amount = `₹${p.amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
    const until = p.periodEnd
      ? new Date(p.periodEnd).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
      : '';
    const text = BILLING(langOf(owner, company)).paid(amount, until, p.invoice.number);
    await this.messaging.sendProactive(
      owner.phone,
      [
        { kind: 'text', text },
        { kind: 'document', mediaId: String(m._id), filename: f.filename, caption: `OCTO invoice ${p.invoice.number}` },
      ],
      { kind: 'template', name: 'octo_billing', language: 'hi', params: [text], preview: text },
      { billing: 'paid' },
    );
    this.log.log(`invoice: SENT TO OWNER - company: ${companyId} - number: ${p.invoice.number}`);
  }

  async share(companyId: Ref, paymentId: string, to: InvoiceShareInput, sharedBy: string): Promise<Wire<InvoiceShareRow>> {
    const recipient = cleanRecipient(to);
    const f = await this.pdf(companyId, paymentId);
    const m = await this.media.save({
      buffer: f.body,
      mimeType: 'application/pdf',
      filename: f.filename,
      phone: recipient.phone,
      companyId: new Types.ObjectId(String(companyId)),
      kind: 'INVOICE',
    });
    const number = (await this.payments.byId(companyId, paymentId))?.invoice?.number ?? '';
    return this.sharing.send(companyId, { kind: 'invoice', mediaId: m._id, paymentId, title: `OCTO invoice ${number}` }, recipient, sharedBy);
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

  private async owner(phone: string) {
    const actor = await this.dir.resolve(phone);
    if (actor.kind !== 'user' || actor.user.role !== 'OWNER') throw new ForbiddenException('Only the owner manages invoices.');
    return actor;
  }
}

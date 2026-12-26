import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { InvoiceShareInput, InvoiceShareRow } from '@octo/shared';
import { randomBytes } from 'crypto';
import { Types } from 'mongoose';
import { publicUrl } from '../common/util';
import { Wire } from '../common/wire';
import { CompanyRepository, PdfShareRepository } from '../repositories';
import { PdfShare } from '../schemas';
import { DirectoryService } from './directory.service';
import { MediaService } from './media.service';
import { MessagingService } from './messaging.service';
import { cleanRecipient, PdfFile, SharedDoc, SharingService } from './sharing.service';

type Ref = Types.ObjectId | string;

/** Link previews (WhatsApp, Telegram, Slack, search engines) fetch the PDF too; those are not opens. */
export const PREVIEW_BOT_RE =
  /whatsapp|facebookexternalhit|facebot|telegrambot|slackbot|twitterbot|linkedinbot|discordbot|skypeuripreview|googlebot|bingbot|bot\b|crawler|spider|preview/i;

export const shareRow = (s: PdfShare): Wire<InvoiceShareRow> => ({
  id: s._id,
  kind: s.kind,
  title: s.title,
  name: s.name,
  phone: s.phone,
  sharedAt: s.createdAt,
  opens: s.opens,
  firstOpenedAt: s.firstOpenedAt ?? null,
  lastOpenedAt: s.lastOpenedAt ?? null,
});

@Injectable()
export class SharingServiceImpl implements SharingService {
  private readonly log = new Logger(SharingService.name);

  constructor(
    private readonly shares: PdfShareRepository,
    private readonly companies: CompanyRepository,
    private readonly media: MediaService,
    private readonly messaging: MessagingService,
    private readonly dir: DirectoryService,
  ) {}

  async send(companyId: Ref, doc: SharedDoc, to: InvoiceShareInput, sharedBy: string): Promise<Wire<InvoiceShareRow>> {
    const { name, phone } = cleanRecipient(to);
    const company = await this.companies.byId(companyId);
    const from = company?.name ?? 'OCTO';
    const token = randomBytes(18).toString('base64url');
    const link = `${publicUrl()}/api/s/${token}`;
    const text = `📄 ${from} shared "${doc.title}" with you on OCTO:\n${link}`;
    await this.messaging.sendProactive(
      phone,
      { kind: 'text', text },
      { kind: 'template', name: 'octo_pdf_share', language: 'en', params: [from, doc.title, link], preview: text },
      { share: doc.kind },
    );
    const s = await this.shares.create({
      companyId: new Types.ObjectId(String(companyId)),
      kind: doc.kind,
      mediaId: new Types.ObjectId(String(doc.mediaId)),
      paymentId: doc.paymentId ? new Types.ObjectId(String(doc.paymentId)) : null,
      title: doc.title,
      token,
      name,
      phone,
      sharedBy,
      opens: 0,
    });
    this.log.log(`share: SENT - company: ${companyId} - ${doc.kind}: ${doc.title} - to: ${name}`);
    return shareRow(s.toObject());
  }

  async open(token: string, userAgent: string, method: string): Promise<PdfFile> {
    const s = /^[A-Za-z0-9_-]{16,64}$/.test(token ?? '') ? await this.shares.byTokenAnyCompany(token) : null;
    const m = s ? await this.media.get(s.mediaId) : null;
    if (!s || !m || String(m.companyId) !== String(s.companyId)) throw new NotFoundException('This link is not valid.');
    const body = await this.media.read(m);
    if (method === 'GET' && !PREVIEW_BOT_RE.test(userAgent ?? '')) {
      const at = new Date();
      await this.shares.countOpen(s.companyId, s._id, at);
      await this.shares.markFirstOpen(s.companyId, s._id, at);
    }
    return { filename: m.filename || 'OCTO.pdf', body };
  }

  async ofPayments(companyId: Ref, paymentIds: Ref[]) {
    const list = paymentIds.length ? await this.shares.ofPayments(companyId, paymentIds) : [];
    return list.map((s) => ({ ...shareRow(s), paymentId: s.paymentId ? String(s.paymentId) : null }));
  }

  async latest(companyId: Ref, limit = 50) {
    return (await this.shares.latest(companyId, limit)).map(shareRow);
  }

  async latestFor(phone: string) {
    const actor = await this.dir.resolve(phone);
    if (actor.kind !== 'user' || actor.user.role !== 'OWNER') return [];
    return this.latest(actor.company._id);
  }

  countsByCompanyAnyCompany() {
    return this.shares.countsByCompanyAnyCompany();
  }
}

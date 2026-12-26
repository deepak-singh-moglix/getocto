import { BadRequestException } from '@nestjs/common';
import type { InvoiceShareInput, InvoiceShareRow } from '@octo/shared';
import { normalizePhone } from '../common/util';
import { Types } from 'mongoose';
import { Wire } from '../common/wire';
import { PdfShareKind } from '../schemas';

type Ref = Types.ObjectId | string;

export interface PdfFile {
  filename: string;
  body: Buffer;
}

/** What is being shared: a stored PDF and how it is named to the person. */
export interface SharedDoc {
  kind: PdfShareKind;
  mediaId: Ref;
  title: string;
  paymentId?: Ref | null;
}

/**
 * PDFs sent to one person at a time on WhatsApp: each gets their own link, and every open of
 * it is counted (link-preview bots are not). Implemented by SharingServiceImpl.
 */
export abstract class SharingService {
  /** Sends `doc` to `to.name` on `to.phone` from this company; `sharedBy` is "owner:<id>" / "admin:<name>". */
  abstract send(companyId: Ref, doc: SharedDoc, to: InvoiceShareInput, sharedBy: string): Promise<Wire<InvoiceShareRow>>;
  /** A link opened: the PDF, counting the open when a person (not a preview bot) fetched it with GET. */
  abstract open(token: string, userAgent: string, method: string): Promise<PdfFile>;
  abstract ofPayments(companyId: Ref, paymentIds: Ref[]): Promise<Wire<InvoiceShareRow & { paymentId: string | null }>[]>;
  /** The company's latest shares of any kind. */
  abstract latest(companyId: Ref, limit?: number): Promise<Wire<InvoiceShareRow>[]>;
  /** Owner portal: the same, for the owner signed in with this phone. */
  abstract latestFor(phone: string): Promise<Wire<InvoiceShareRow>[]>;
  abstract countsByCompanyAnyCompany(): Promise<{ _id: Types.ObjectId; sent: number; opened: number }[]>;
}

/** A recipient as typed: a name (60 characters at most) and an Indian mobile in 91XXXXXXXXXX form. */
export function cleanRecipient(to: Partial<InvoiceShareInput> | null | undefined): InvoiceShareInput {
  const name = String(to?.name ?? '')
    .trim()
    .slice(0, 60);
  const phone = normalizePhone(String(to?.phone ?? ''));
  if (!name) throw new BadRequestException('Whom is it for? Enter a name.');
  if (!/^91[6-9]\d{9}$/.test(phone)) throw new BadRequestException('Enter a 10-digit mobile number.');
  return { name, phone };
}

/** "Gupta CA 98100 11111", "98100 11111 Gupta CA", "Gupta CA - +91 9810011111" → name and phone. */
export function parseRecipient(text: string): InvoiceShareInput | null {
  const m = (text ?? '').match(/(\+?91[\s-]?)?([6-9](?:[\s-]?\d){9})(?!\d)/);
  if (!m) return null;
  const phone = m[2]!.replace(/\D/g, '');
  const name = (text.slice(0, m.index) + ' ' + text.slice(m.index! + m[0].length))
    .replace(/\b(ko|bhejo|bhej do|send|to|number|no\.?|naam)\b/gi, ' ')
    .replace(/[,:;\-–|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return name ? { name, phone } : null;
}

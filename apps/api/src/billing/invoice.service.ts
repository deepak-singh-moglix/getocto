import type { InvoicePartyView, InvoiceShareInput, InvoiceShareRow } from '@octo/shared';
import { Types } from 'mongoose';
import { Wire } from '../common/wire';
import { BillingPayment } from '../schemas';

import { PdfFile } from '../core/sharing.service';

type Ref = Types.ObjectId | string;

/**
 * Tax invoices for subscription payments: issuing (numbered once), the PDF, and sending one to a
 * person on WhatsApp with their own link (SharingService counts the opens).
 * Implemented by InvoiceServiceImpl.
 */
export abstract class InvoiceService {
  /** Gives a captured payment its invoice (once; a second call returns it unchanged). */
  abstract issue(companyId: Ref, paymentId: Ref): Promise<BillingPayment | null>;
  abstract pdf(companyId: Ref, paymentId: string): Promise<PdfFile>;
  /** After a payment: issues the invoice and sends "✅ Payment received" with the PDF to the owner (once). */
  abstract notifyPaid(companyId: Ref, paymentId: Ref): Promise<void>;
  /** Sends the invoice to `name` on `phone` (WhatsApp) with a link only they get. */
  abstract share(companyId: Ref, paymentId: string, to: InvoiceShareInput, sharedBy: string): Promise<Wire<InvoiceShareRow>>;
  /** Owner portal: the same, for the owner signed in with this phone. */
  abstract pdfFor(phone: string, paymentId: string): Promise<PdfFile>;
  abstract shareFor(phone: string, paymentId: string, to: InvoiceShareInput): Promise<Wire<InvoiceShareRow>>;
  /** Who invoices are made out to: business name, GSTIN (optional), address. */
  abstract setDetailsFor(phone: string, details: Partial<InvoicePartyView>): Promise<Wire<InvoicePartyView>>;
}

import { Schema, Types } from 'mongoose';

type Id = Types.ObjectId;
const ObjectId = Schema.Types.ObjectId;

export const PDF_SHARE_KINDS = ['invoice', 'report'] as const;
export type PdfShareKind = (typeof PDF_SHARE_KINDS)[number];

/**
 * A PDF (an invoice, the owner summary) sent to one person on WhatsApp. Each person gets their
 * own link, so every open is counted for them.
 */
export interface PdfShare {
  _id: Id;
  companyId: Id;
  kind: PdfShareKind;
  /** The stored PDF the link opens. */
  mediaId: Id;
  /** For an invoice: its payment. */
  paymentId?: Id | null;
  /** "Invoice OCTO/2026-27/0001", "Malik Summary · 25 Dec 2026". */
  title: string;
  /** The secret in the link (/api/s/<token>). */
  token: string;
  name: string;
  phone: string;
  /** "owner:<userId>" or "admin:<username>". */
  sharedBy: string;
  /** Times opened by a person (link-preview bots are not counted). */
  opens: number;
  firstOpenedAt?: Date | null;
  lastOpenedAt?: Date | null;
  createdAt: Date;
}
export const PdfShareSchema = new Schema<PdfShare>(
  {
    companyId: { type: ObjectId, required: true },
    kind: { type: String, enum: PDF_SHARE_KINDS, required: true },
    mediaId: { type: ObjectId, required: true },
    paymentId: { type: ObjectId, default: null },
    title: { type: String, required: true },
    token: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    phone: { type: String, required: true },
    sharedBy: { type: String, required: true },
    opens: { type: Number, default: 0 },
    firstOpenedAt: { type: Date, default: null },
    lastOpenedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
PdfShareSchema.index({ companyId: 1, createdAt: -1 });
PdfShareSchema.index({ companyId: 1, paymentId: 1 });

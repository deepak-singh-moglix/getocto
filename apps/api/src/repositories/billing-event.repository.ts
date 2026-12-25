import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { BillingEvent } from '../schemas';
import { BaseRepository } from './base.repository';

/** Razorpay webhook events already applied (platform data). */
@Injectable()
export class BillingEventRepository extends BaseRepository<BillingEvent> {
  constructor(@InjectModel('BillingEvent') model: Model<BillingEvent>) {
    super(model);
  }

  /** Notes the event; false when it was already there (a retry). */
  async claim(eventId: string, type: string, razorpaySubscriptionId: string | null): Promise<boolean> {
    const r = await this.model.updateOne({ eventId }, { $setOnInsert: { eventId, type, razorpaySubscriptionId } }, { upsert: true });
    return r.upsertedCount === 1;
  }

  /** Forgets an event that failed half-way, so Razorpay's retry applies it. */
  release(eventId: string) {
    return this.model.deleteOne({ eventId });
  }
}

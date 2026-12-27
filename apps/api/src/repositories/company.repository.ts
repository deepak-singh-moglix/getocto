import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Lang } from '../common/i18n';
import { Company } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = string;

/** Customers (one per contractor firm). A company is its own scope: no companyId filter. */
@Injectable()
export class CompanyRepository extends BaseRepository<Company> {
  constructor(@InjectModel('Company') model: Model<Company>) {
    super(model);
  }

  byId(id: Ref) {
    return this.one(this.model.findById(id).lean());
  }

  /** Every company, newest first (platform admin, scheduler). */
  all() {
    return this.many(this.model.find().sort({ createdAt: -1 }).lean());
  }

  /** Names of these companies. */
  names(ids: Ref[]) {
    return this.many<Pick<Company, 'id' | 'name'>>(this.model.find({ _id: { $in: ids } }, { name: 1 }).lean());
  }

  setWageDay(id: Ref, day: number) {
    return this.model.updateOne({ _id: id }, { $set: { 'settings.wageDay': day } });
  }

  /** The bot's reply language for the team (people who picked their own keep theirs). */
  setLanguage(id: Ref, language: Lang) {
    return this.model.updateOne({ _id: id }, { $set: { 'settings.language': language } });
  }

  /** The owner runs the site themself: they get the haazri and progress prompts. */
  setOwnerOnSite(id: Ref) {
    return this.model.updateOne({ _id: id }, { $set: { ownerOnSite: true } });
  }

  /** A setup nudge went out on this IST day. */
  setOnboardingNudged(id: Ref, dayKey: string) {
    return this.model.updateOne({ _id: id }, { $set: { 'onboarding.nudgedOn': dayKey } });
  }

  /** Every setup step is done: no more setup nudges. */
  setOnboardingDone(id: Ref) {
    return this.model.updateOne({ _id: id, 'onboarding.doneAt': null }, { $set: { 'onboarding.doneAt': new Date() } });
  }
}

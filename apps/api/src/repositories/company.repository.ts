import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Company } from '../schemas';
import { BaseRepository } from './base.repository';

@Injectable()
export class CompanyRepository extends BaseRepository<Company> {
  constructor(@InjectModel('Company') model: Model<Company>) {
    super(model);
  }
}

import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Attendance } from '../schemas';
import { BaseRepository } from './base.repository';

@Injectable()
export class AttendanceRepository extends BaseRepository<Attendance> {
  constructor(@InjectModel('Attendance') model: Model<Attendance>) {
    super(model);
  }
}

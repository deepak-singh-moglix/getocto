import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { Subject } from 'rxjs';

export type LiveEvent =
  | { type: 'message'; message: any }
  | { type: 'typing'; phone: string; on: boolean }
  | { type: 'data-changed'; companyId?: string };

/** In-process event bus. The web simulator subscribes via SSE. */
@Injectable()
export class EventsService {
  readonly stream = new Subject<LiveEvent>();
  /** Money on these sites changed (an expense recorded, corrected, moved or undone). */
  readonly spend = new Subject<{ companyId: Types.ObjectId; siteIds: Types.ObjectId[] }>();
  emit(e: LiveEvent) {
    this.stream.next(e);
  }
}

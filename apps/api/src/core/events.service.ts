import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';

export type LiveEvent =
  | { type: 'message'; message: any }
  | { type: 'typing'; phone: string; on: boolean }
  | { type: 'data-changed'; companyId?: string };

/** In-process event bus. The web simulator subscribes via SSE. */
@Injectable()
export class EventsService {
  readonly stream = new Subject<LiveEvent>();
  emit(e: LiveEvent) {
    this.stream.next(e);
  }
}

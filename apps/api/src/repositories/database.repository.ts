import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';

/** Operations on the whole database rather than one collection (dev tools only). */
@Injectable()
export class DatabaseRepository {
  constructor(@InjectConnection() private readonly conn: Connection) {}

  /** Empties every collection except the ones named (by collection name, e.g. 'leads'). */
  async clearAllExcept(keep: string[]): Promise<void> {
    for (const c of Object.values(this.conn.collections)) if (!keep.includes(c.collectionName)) await c.deleteMany({});
  }
}

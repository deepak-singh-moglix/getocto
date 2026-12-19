import { Injectable, NotFoundException } from '@nestjs/common';
import type { Khata } from '@octo/shared';
import { Wire } from '../common/wire';
import { KhataService } from '../flows/khata.service';
import { PublicService } from './public.service';

@Injectable()
export class PublicServiceImpl implements PublicService {
  constructor(private readonly khata: KhataService) {}

  async khataPage(token: string): Promise<Wire<Khata>> {
    const k = await this.khata.forLink(token);
    if (!k) throw new NotFoundException('Link expired or invalid');
    // The dealer sees their own name only, not their phone or other details.
    return { ...k, dealer: { name: k.dealer.name } };
  }
}

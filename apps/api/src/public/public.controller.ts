import { Controller, Get, Param } from '@nestjs/common';
import type { Khata } from '@octo/shared';
import { Wire } from '../common/wire';
import { PublicService } from './public.service';

/** Pages opened from a WhatsApp link without a login. Access is the signed token itself. */
@Controller('public')
export class PublicController {
  constructor(private readonly pages: PublicService) {}

  @Get('khata/:token')
  khataPage(@Param('token') token: string): Promise<Wire<Khata>> {
    return this.pages.khataPage(token);
  }
}

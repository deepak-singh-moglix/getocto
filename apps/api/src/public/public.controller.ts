import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { KhataFlow } from '../flows/khata.flow';

/** Pages opened from a WhatsApp link without a login. Access is the signed token itself. */
@Controller('public')
export class PublicController {
  constructor(private readonly khata: KhataFlow) {}

  @Get('khata/:token')
  async khataPage(@Param('token') token: string) {
    const k = await this.khata.forLink(token);
    if (!k) throw new NotFoundException('Link expired or invalid');
    return { ...k, dealer: { name: k.dealer.name } };
  }
}

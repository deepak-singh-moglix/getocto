import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { AdminGuard } from '../auth/auth.guards';
import { PlatformService } from './platform.service';

/** OCTO team portal: business overview and customers (admin login). */
@Controller('admin')
@UseGuards(AdminGuard)
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Get('platform/stats')
  stats() {
    return this.platform.stats();
  }

  @Get('customers')
  customers() {
    return this.platform.customers();
  }

  @Get('customers/:id')
  customer(@Param('id') id: string) {
    return this.platform.customer(id);
  }
}

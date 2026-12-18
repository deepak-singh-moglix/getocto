import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import type { DevDirectory, DevInfo } from '@octo/shared';
import { AdminGuard } from '../auth/auth.guards';
import { Wire } from '../common/wire';
import { DevService, WhatsAppGroupInput } from './dev.service';

/** Admin console endpoints (admin login required). */
@Controller('admin')
@UseGuards(AdminGuard)
export class DevController {
  constructor(private readonly dev: DevService) {}

  @Get('info')
  info(): Wire<DevInfo> {
    return this.dev.info();
  }

  @Get('directory')
  directory(): Promise<Wire<DevDirectory>> {
    return this.dev.directory();
  }

  @Post('groups/whatsapp')
  createWhatsAppGroup(@Body() body: WhatsAppGroupInput) {
    return this.dev.createWhatsAppGroup(body ?? ({} as WhatsAppGroupInput));
  }

  @Post('groups/:id/invite-link')
  inviteLink(@Param('id') id: string) {
    return this.dev.inviteLink(id);
  }

  @Get('dashboard')
  dashboard(@Query('companyId') companyId: string) {
    return this.dev.dashboard(companyId);
  }

  @Post('run/:job')
  run(@Param('job') job: string, @Body() body: { companyId?: string }) {
    return this.dev.run(job, body?.companyId);
  }

  @Post('expire-window/:phone')
  expire(@Param('phone') phone: string) {
    return this.dev.expireWindow(phone);
  }

  @Post('reset')
  reset() {
    return this.dev.reset();
  }

  @Post('seed')
  seed() {
    return this.dev.seed();
  }
}

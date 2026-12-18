import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import type { Lead as LeadDto } from '@octo/shared';
import { AdminGuard, Sess } from '../auth/auth.guards';
import type { Session } from '../auth/auth.service';
import { Wire } from '../common/wire';
import { LeadsService } from './leads.service';

/** Demo requests from the website's contact page, and the admin's sales pipeline. */
@Controller()
export class LeadsController {
  constructor(private readonly leads: LeadsService) {}

  @Post('leads')
  @HttpCode(201)
  create(@Body() b: Record<string, unknown>, @Req() req: Request) {
    const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '')
      .split(',')[0]
      .trim();
    return this.leads.submit(b, ip);
  }

  @Get('admin/leads')
  @UseGuards(AdminGuard)
  list(@Query('status') status?: string): Promise<Wire<LeadDto[]>> {
    return this.leads.list(status);
  }

  @Post('admin/leads')
  @UseGuards(AdminGuard)
  add(@Body() b: Record<string, unknown>, @Sess() s: Session): Promise<Wire<LeadDto>> {
    return this.leads.add(b, s);
  }

  @Patch('admin/leads/:id')
  @UseGuards(AdminGuard)
  update(@Param('id') id: string, @Body() b: { status?: string; followUpAt?: string | null; note?: string }, @Sess() s: Session): Promise<Wire<LeadDto>> {
    return this.leads.update(id, b, s);
  }

  @Post('admin/leads/:id/activity')
  @UseGuards(AdminGuard)
  activity(@Param('id') id: string, @Body() b: { kind?: string; text?: string }, @Sess() s: Session): Promise<Wire<LeadDto>> {
    return this.leads.addActivity(id, b, s);
  }

  @Post('admin/leads/:id/convert')
  @UseGuards(AdminGuard)
  convert(@Param('id') id: string, @Body() b: { companyId?: string }, @Sess() s: Session): Promise<Wire<LeadDto>> {
    return this.leads.convert(id, b?.companyId, s);
  }
}

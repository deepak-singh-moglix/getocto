import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { CallsQuery, LlmUsageService, UsageQuery } from '../ai/llm-usage.service';
import { AdminGuard } from '../auth/auth.guards';
import { PlatformService } from './platform.service';
import type { AiCallDetail, AiCallPage, AiUsageSummary, Customer, CustomerRow, PlatformStats } from '@octo/shared';
import { Wire } from '../common/wire';

/** OCTO team portal: business overview and customers (admin login). */
@Controller('admin')
@UseGuards(AdminGuard)
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly llm: LlmUsageService,
  ) {}

  @Get('platform/stats')
  async stats(): Promise<Wire<PlatformStats>> {
    return this.platform.stats();
  }

  @Get('customers')
  async customers(): Promise<Wire<CustomerRow[]>> {
    return this.platform.customers();
  }

  @Get('customers/:id')
  async customer(@Param('id') id: string): Promise<Wire<Customer>> {
    return this.platform.customer(id);
  }

  /** AI spend: totals, breakdowns, most expensive calls. */
  @Get('ai-usage')
  async aiUsage(@Query() q: UsageQuery): Promise<Wire<AiUsageSummary>> {
    return this.llm.summary(q);
  }

  @Get('ai-calls')
  async aiCalls(@Query() q: CallsQuery): Promise<Wire<AiCallPage>> {
    return this.llm.list(q);
  }

  @Get('ai-calls/:id')
  async aiCall(@Param('id') id: string): Promise<Wire<AiCallDetail>> {
    return this.llm.detail(id);
  }
}

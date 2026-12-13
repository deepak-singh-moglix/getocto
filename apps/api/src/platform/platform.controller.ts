import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { CallsQuery, LlmUsageService, UsageQuery } from '../ai/llm-usage.service';
import { AdminGuard } from '../auth/auth.guards';
import { PlatformService } from './platform.service';

/** OCTO team portal: business overview and customers (admin login). */
@Controller('admin')
@UseGuards(AdminGuard)
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly llm: LlmUsageService,
  ) {}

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

  /** AI spend: totals, breakdowns, most expensive calls. */
  @Get('ai-usage')
  aiUsage(@Query() q: UsageQuery) {
    return this.llm.summary(q);
  }

  @Get('ai-calls')
  aiCalls(@Query() q: CallsQuery) {
    return this.llm.list(q);
  }

  @Get('ai-calls/:id')
  aiCall(@Param('id') id: string) {
    return this.llm.detail(id);
  }
}

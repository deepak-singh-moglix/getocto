import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CallsQuery, LlmUsageService, UsageQuery } from '../ai/llm-usage.service';
import { AdminGuard } from '../auth/auth.guards';
import { PlatformService } from './platform.service';
import type {
  AiCallDetail,
  AiCallPage,
  AiUsageSummary,
  Customer,
  CustomerLanguages,
  CustomerRow,
  DeliveryStats,
  FailedSend,
  MessageTraceDto,
  PlatformStats,
} from '@octo/shared';
import { TraceService } from '../core/trace.service';
import { Wire } from '../common/wire';

/** OCTO team portal: business overview and customers (admin login). */
@Controller('admin')
@UseGuards(AdminGuard)
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly llm: LlmUsageService,
    private readonly trace: TraceService,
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

  /** The bot's reply language for the company and each person. */
  @Get('customers/:id/language')
  async languages(@Param('id') id: string): Promise<CustomerLanguages> {
    return this.platform.languages(id);
  }

  @Post('customers/:id/language')
  @HttpCode(200)
  async setLanguage(@Param('id') id: string, @Body() body: { team?: unknown; userId?: unknown; language?: unknown }): Promise<CustomerLanguages> {
    return this.platform.setLanguage(id, body);
  }

  /** Messages that did not reach the person: our send failed, or Meta's receipt said failed. */
  @Get('failed-sends')
  async failedSends(@Query('days') days?: string): Promise<Wire<FailedSend[]>> {
    return this.platform.failedSends(Number(days) || 7);
  }

  /** WhatsApp sends in the period, by how far they got: sent, delivered, read, failed. */
  @Get('delivery-stats')
  async deliveryStats(@Query('days') days?: string): Promise<DeliveryStats> {
    return this.platform.deliveryStats(Number(days) || 7);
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

  /** Step-by-step traces of inbound messages, newest first (`conv`: one chat). */
  @Get('traces')
  async traces(@Query('conv') conv?: string, @Query('limit') limit?: string): Promise<Wire<MessageTraceDto>[]> {
    return this.trace.latest({ conv, limit: Number(limit) || undefined });
  }

  /** The trace of one inbound message, by its message log id. */
  @Get('traces/message/:id')
  async traceOf(@Param('id') id: string): Promise<Wire<MessageTraceDto> | null> {
    return this.trace.ofMessage(id);
  }
}

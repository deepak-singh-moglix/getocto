import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import type { BugReport, ErrorReport } from '@octo/shared';
import { AdminGuard } from '../auth/auth.guards';
import { DiagnosticsService } from './diagnostics.service';

/** Admin Errors page and "Copy bug report" (admin login, read-only). */
@Controller('admin')
@UseGuards(AdminGuard)
export class DiagnosticsController {
  constructor(private readonly diagnostics: DiagnosticsService) {}

  @Get('errors')
  async errors(@Query('days') days?: string): Promise<ErrorReport> {
    return this.diagnostics.errors(Number(days) || 3);
  }

  @Get('bug-report/:id')
  async bugReport(@Param('id') id: string): Promise<BugReport> {
    return this.diagnostics.bugReport(id);
  }
}

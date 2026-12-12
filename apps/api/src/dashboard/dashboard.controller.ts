import { Body, Controller, ForbiddenException, Get, HttpCode, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { Sess, SessionGuard } from '../auth/auth.guards';
import type { Session } from '../auth/auth.service';
import { DashboardService } from './dashboard.service';
import { PortalReportService } from './portal-report.service';
import { PortalService } from './portal.service';

/** A dashboard session comes from a WhatsApp magic link or OTP, never the phone-only simulator login. */
function dashUser(s: Session) {
  if (s.kind !== 'user' || !['magic', 'otp'].includes(s.via ?? '')) throw new ForbiddenException('Open the dashboard from the WhatsApp link or log in with the code.');
  return s.phone;
}

@Controller('dash')
export class DashboardController {
  constructor(
    private readonly dash: DashboardService,
    private readonly portal: PortalService,
    private readonly reports: PortalReportService,
  ) {}

  @Post('magic')
  @HttpCode(200)
  magic(@Body() body: { token: string }) {
    return this.dash.magic(body?.token);
  }

  @Post('otp/request')
  @HttpCode(200)
  requestOtp(@Body() body: { phone: string }) {
    return this.dash.requestOtp(body?.phone);
  }

  @Post('otp/verify')
  @HttpCode(200)
  verifyOtp(@Body() body: { phone: string; code: string }) {
    return this.dash.verifyOtp(body?.phone, body?.code);
  }

  @Get('summary')
  @UseGuards(SessionGuard)
  summary(@Sess() s: Session) {
    return this.dash.summary(dashUser(s));
  }

  @Get('export.csv')
  @UseGuards(SessionGuard)
  async csv(@Sess() s: Session, @Res() res: Response) {
    const { filename, body } = await this.dash.csv(dashUser(s));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(body);
  }

  /* ── Owner portal (date range: ?from=YYYY-MM-DD&to=YYYY-MM-DD, default this month) ── */

  @Get('me')
  @UseGuards(SessionGuard)
  me(@Sess() s: Session) {
    return this.portal.me(dashUser(s));
  }

  @Get('overview')
  @UseGuards(SessionGuard)
  overview(@Sess() s: Session, @Query('from') from?: string, @Query('to') to?: string) {
    return this.portal.overview(dashUser(s), this.portal.range(from, to));
  }

  @Get('site/:id')
  @UseGuards(SessionGuard)
  site(@Sess() s: Session, @Param('id') id: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.portal.site(dashUser(s), id, this.portal.range(from, to));
  }

  @Get('ledger')
  @UseGuards(SessionGuard)
  ledger(@Sess() s: Session, @Query('from') from?: string, @Query('to') to?: string, @Query('site') site?: string) {
    return this.portal.ledgerRows(dashUser(s), this.portal.range(from, to), site || undefined);
  }

  @Get('labour')
  @UseGuards(SessionGuard)
  labour(@Sess() s: Session, @Query('from') from?: string, @Query('to') to?: string) {
    return this.portal.labour(dashUser(s), this.portal.range(from, to));
  }

  @Get('dealers')
  @UseGuards(SessionGuard)
  dealers(@Sess() s: Session) {
    return this.portal.dealers(dashUser(s));
  }

  @Get('alerts')
  @UseGuards(SessionGuard)
  alerts(@Sess() s: Session) {
    return this.portal.alertList(dashUser(s));
  }

  /** ?type=summary|ledger|materials|labour|dealers&format=csv|pdf&site=<id> */
  @Get('report')
  @UseGuards(SessionGuard)
  async report(
    @Sess() s: Session,
    @Res() res: Response,
    @Query('type') type = 'summary',
    @Query('format') format = 'csv',
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('site') site?: string,
  ) {
    const phone = dashUser(s);
    const r = this.portal.range(from, to);
    const out = format === 'pdf' ? await this.reports.pdf(phone, r, site || undefined) : await this.reports.csv(phone, type, r, site || undefined);
    res.setHeader('Content-Type', format === 'pdf' ? 'application/pdf' : 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    res.send(out.body);
  }
}

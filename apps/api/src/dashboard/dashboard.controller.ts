import { Body, Controller, ForbiddenException, Get, HttpCode, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { Sess, SessionGuard } from '../auth/auth.guards';
import type { Session } from '../auth/auth.service';
import { DashboardService } from './dashboard.service';
import { PortalLedgerService } from './portal-ledger.service';
import { PortalReportService } from './portal-report.service';
import { PortalService } from './portal.service';
import type {
  WageSheetView,
  AlertRow,
  BudgetInput,
  BudgetView,
  DashSummary,
  DealerAccount,
  LabourGrid,
  LanguageSettings,
  LedgerRow,
  Overview,
  PortalMe,
  RemovedEntry,
  SiteDetail,
  TokenResponse,
} from '@octo/shared';
import { Wire } from '../common/wire';

/** A dashboard session comes from a WhatsApp magic link or OTP, never the phone-only simulator login. */
export function dashUser(s: Session) {
  if (s.kind !== 'user' || !['magic', 'otp'].includes(s.via ?? ''))
    throw new ForbiddenException('Open the dashboard from the WhatsApp link or log in with the code.');
  return s.phone;
}

@Controller('dash')
export class DashboardController {
  constructor(
    private readonly dash: DashboardService,
    private readonly portal: PortalService,
    private readonly reports: PortalReportService,
    private readonly ledgerRows: PortalLedgerService,
  ) {}

  @Post('magic')
  @HttpCode(200)
  async magic(@Body() body: { token: string }): Promise<Wire<TokenResponse>> {
    return this.dash.magic(body?.token);
  }

  @Post('otp/request')
  @HttpCode(200)
  requestOtp(@Body() body: { phone: string }) {
    return this.dash.requestOtp(body?.phone);
  }

  @Post('otp/verify')
  @HttpCode(200)
  async verifyOtp(@Body() body: { phone: string; code: string }): Promise<Wire<TokenResponse>> {
    return this.dash.verifyOtp(body?.phone, body?.code);
  }

  @Get('summary')
  @UseGuards(SessionGuard)
  async summary(@Sess() s: Session): Promise<Wire<DashSummary>> {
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
  async me(@Sess() s: Session): Promise<Wire<PortalMe>> {
    return this.portal.me(dashUser(s));
  }

  @Get('overview')
  @UseGuards(SessionGuard)
  async overview(@Sess() s: Session, @Query('from') from?: string, @Query('to') to?: string): Promise<Wire<Overview>> {
    return this.portal.overview(dashUser(s), this.portal.range(from, to));
  }

  @Get('site/:id')
  @UseGuards(SessionGuard)
  async site(@Sess() s: Session, @Param('id') id: string, @Query('from') from?: string, @Query('to') to?: string): Promise<Wire<SiteDetail>> {
    return this.portal.site(dashUser(s), id, this.portal.range(from, to));
  }

  @Get('ledger')
  @UseGuards(SessionGuard)
  async ledger(@Sess() s: Session, @Query('from') from?: string, @Query('to') to?: string, @Query('site') site?: string): Promise<Wire<LedgerRow[]>> {
    return this.ledgerRows.rows(dashUser(s), this.portal.range(from, to), site || undefined);
  }

  /** The owner removes a wrong entry (its whole group), with a reason. */
  @Post('ledger/:group/remove')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async removeEntry(@Sess() s: Session, @Param('group') group: string, @Body() body: { reason?: string }): Promise<RemovedEntry> {
    return this.ledgerRows.remove(dashUser(s), group, body?.reason ?? '');
  }

  @Get('labour')
  @UseGuards(SessionGuard)
  async labour(@Sess() s: Session, @Query('from') from?: string, @Query('to') to?: string): Promise<Wire<LabourGrid>> {
    return this.portal.labour(dashUser(s), this.portal.range(from, to));
  }

  @Get('dealers')
  @UseGuards(SessionGuard)
  async dealers(@Sess() s: Session): Promise<Wire<DealerAccount[]>> {
    return this.portal.dealers(dashUser(s));
  }

  /** The owner's budget form for one site (whole project). */
  @Post('site/:id/budget')
  @UseGuards(SessionGuard)
  async setBudget(@Sess() s: Session, @Param('id') id: string, @Body() body: BudgetInput): Promise<Wire<BudgetView | null>> {
    return this.portal.setBudget(dashUser(s), id, body);
  }

  /** A site's hafta sheet. ?site=<id>&week=<last day of the wage week, YYYY-MM-DD> (default: this week). */
  @Get('wages')
  @UseGuards(SessionGuard)
  async wageSheet(@Sess() s: Session, @Query('site') site: string, @Query('week') week?: string): Promise<Wire<WageSheetView>> {
    return this.portal.wageSheet(dashUser(s), site, week);
  }

  /** Owner approves the sheet (supervisors get it on WhatsApp) or marks it paid from their own pocket. */
  @Post('wages/:action')
  @UseGuards(SessionGuard)
  async wageAction(@Sess() s: Session, @Param('action') action: string, @Body() body: { site: string; week: string }): Promise<Wire<WageSheetView>> {
    return this.portal.wageAction(dashUser(s), action, body?.site, body?.week);
  }

  /** The weekday the hafta is paid on (0 = Sunday … 6 = Saturday). */
  @Post('settings/wage-day')
  @UseGuards(SessionGuard)
  async wageDay(@Sess() s: Session, @Body() body: { day: number }) {
    return this.portal.setWageDay(dashUser(s), body?.day);
  }

  /** The bot's reply language: the person's own, and (owner) the team default. */
  @Get('settings/language')
  @UseGuards(SessionGuard)
  async language(@Sess() s: Session): Promise<LanguageSettings> {
    return this.dash.language(dashUser(s));
  }

  @Post('settings/language')
  @UseGuards(SessionGuard)
  async setLanguage(@Sess() s: Session, @Body() body: { mine?: unknown; team?: unknown }): Promise<LanguageSettings> {
    return this.dash.setLanguage(dashUser(s), body);
  }

  @Get('alerts')
  @UseGuards(SessionGuard)
  async alerts(@Sess() s: Session): Promise<Wire<AlertRow[]>> {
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

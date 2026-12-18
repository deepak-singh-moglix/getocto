import { BadRequestException, Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AdminGuard } from '../auth/auth.guards';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { AiService } from '../ai/ai.service';
import { istDateKey, normalizePhone } from '../common/util';
import { DirectoryService } from '../core/directory.service';
import { EventsService } from '../core/events.service';
import { GroupService, groupKey } from '../core/group.service';
import { WhatsAppAdapter } from '../channels/whatsapp/whatsapp.adapter';
import { LedgerService } from '../core/ledger.service';
import { ReportService } from '../flows/report.service';
import { JobName, SchedulerService } from '../flows/scheduler.service';
import { Alert, DailyProgress, LedgerEntry, MaterialReceipt, Payee, UpiPayment } from '../schemas';
import { ANY_COMPANY } from '../core/tenancy';
import { config } from '../config';
import type { DevDirectory, DevInfo, Person, Role } from '@octo/shared';
import { Wire } from '../common/wire';

/**
 * Admin console endpoints (admin login required). Seed/reset are also blocked in
 * production unless DEV_TOOLS=true.
 */
@Controller('admin')
@UseGuards(AdminGuard)
export class DevController {
  constructor(
    @InjectConnection() private readonly conn: Connection,
    @InjectModel('LedgerEntry') private readonly entries: Model<LedgerEntry>,
    @InjectModel('UpiPayment') private readonly payments: Model<UpiPayment>,
    @InjectModel('Payee') private readonly payees: Model<Payee>,
    @InjectModel('MaterialReceipt') private readonly receipts: Model<MaterialReceipt>,
    @InjectModel('DailyProgress') private readonly progress: Model<DailyProgress>,
    @InjectModel('Alert') private readonly alerts: Model<Alert>,
    private readonly dir: DirectoryService,
    private readonly ledger: LedgerService,
    private readonly scheduler: SchedulerService,
    private readonly reports: ReportService,
    private readonly events: EventsService,
    private readonly ai: AiService,
    private readonly groups: GroupService,
    private readonly wa: WhatsAppAdapter,
  ) {}

  private destructiveGuard() {
    if (config.isProd && !config.devTools) throw new BadRequestException('dev tools disabled');
  }

  @Get('info')
  info(): Wire<DevInfo> {
    return {
      aiEngine: this.ai.engineName,
      aiReadsImages: this.ai.readsImages,
      whatsapp: !!(config.whatsapp.phoneNumberId && config.whatsapp.accessToken),
      today: istDateKey(),
    };
  }

  /** Everyone the simulator can "be": owners, supervisors, dealers, plus anyone who messaged. */
  @Get('directory')
  async directory(): Promise<Wire<DevDirectory>> {
    const [companies, users, dealers, sites, states, groups] = await Promise.all([
      this.dir.companies.find().lean(),
      this.dir.users.find().setOptions(ANY_COMPANY).lean(),
      this.dir.dealers
        .find({ phone: { $ne: null } })
        .setOptions(ANY_COMPANY)
        .lean(),
      this.dir.sites.find().setOptions(ANY_COMPANY).lean(),
      this.dir.states.find().lean(),
      this.groups.groups.find({ active: true }).setOptions(ANY_COMPANY).lean(),
    ]);
    const cname = (id: any) => companies.find((c) => String(c._id) === String(id))?.name ?? '';
    const sname = (ids: any[]) => sites.filter((s) => ids.some((i) => String(i) === String(s._id))).map((s) => s.name);
    const people: Wire<Person>[] = [
      ...users.map((u) => ({
        phone: u.phone,
        name: u.name,
        role: u.role as Role,
        company: cname(u.companyId),
        companyId: String(u.companyId),
        sites: u.role === 'OWNER' ? sites.filter((s) => String(s.companyId) === String(u.companyId)).map((s) => s.name) : sname(u.siteIds),
      })),
      ...dealers.map((d) => ({
        phone: d.phone!,
        name: d.name,
        role: 'DEALER' as const,
        company: cname(d.companyId),
        companyId: String(d.companyId),
        sites: [] as string[],
      })),
      ...(await this.dir.trades.find({ active: true }).setOptions(ANY_COMPANY).lean()).map((t) => ({
        phone: t.phone,
        name: `${t.name} (${t.trade})`,
        role: 'TRADE' as const,
        company: cname(t.companyId),
        companyId: String(t.companyId),
        sites: sname(t.siteIds),
      })),
    ];
    const memberName = (phone: string) => users.find((u) => u.phone === phone)?.name ?? dealers.find((d) => d.phone === phone)?.name ?? `+${phone}`;
    for (const g of groups)
      people.push({
        phone: groupKey(g),
        name: g.name,
        role: 'GROUP',
        company: cname(g.companyId),
        companyId: String(g.companyId),
        sites: g.siteId ? sname([g.siteId]) : [],
        members: g.members.map((m) => ({ phone: m, name: memberName(m) })),
        channel: g.channel,
        inviteLink: g.inviteLink ?? null,
        externalId: g.externalId ?? null,
      } as any);
    const seen = new Set(people.map((p) => p.phone));
    for (const s of states)
      if (!seen.has(s.phone)) people.push({ phone: s.phone, name: `+${s.phone}`, role: 'UNKNOWN', company: '', companyId: '', sites: [] });
    const windows = Object.fromEntries(states.map((s) => [s.phone, s.lastInboundAt ?? null]));
    return { people, windows, companies: companies.map((c) => ({ id: String(c._id), name: c.name })) };
  }

  /**
   * Creates a real WhatsApp group owned by the business number (Groups API). The group id and
   * invite link arrive by the group_lifecycle_update webhook; share the link with the team.
   */
  @Post('groups/whatsapp')
  async createWhatsAppGroup(@Body() body: { companyId: string; name: string; siteId?: string; siteName?: string }) {
    if (!Types.ObjectId.isValid(body.companyId ?? '') || !body.name?.trim()) throw new BadRequestException('companyId and name required');
    const company = await this.dir.companies.findById(body.companyId).lean();
    if (!company) throw new BadRequestException('Unknown company');
    const site =
      body.siteId && Types.ObjectId.isValid(body.siteId)
        ? await this.dir.sites.findOne({ _id: body.siteId, companyId: company._id }).setOptions(ANY_COMPANY).lean()
        : body.siteName
          ? await this.dir.sites.findOne({ name: body.siteName, companyId: company._id }).setOptions(ANY_COMPANY).lean()
          : null;
    const { requestId, raw } = await this.wa.createGroup(body.name.trim(), `${company.name}${site ? ` · ${site.name}` : ''} — OCTO site hisaab`);
    const owner = await this.dir.owner(company._id);
    const g = await this.groups.create({
      companyId: company._id,
      name: body.name,
      siteId: site?._id ?? null,
      channel: 'whatsapp',
      members: [],
      createdBy: owner!._id,
      requestId: requestId ?? null,
    });
    await this.dir.setState(groupKey(g), { channel: 'whatsapp' });
    this.events.emit({ type: 'data-changed' });
    return { id: String(g._id), key: groupKey(g), requestId, graph: raw };
  }

  /** Fetches (and stores) the invite link of a WhatsApp group. */
  @Post('groups/:id/invite-link')
  async inviteLink(@Param('id') id: string) {
    const g = await this.groups.byKey(`g:${id}`);
    if (!g?.externalId) throw new BadRequestException('Group not ready on WhatsApp yet (waiting for group_create webhook)');
    const link = await this.wa.inviteLink(g.externalId);
    await this.groups.update(g._id, { inviteLink: link });
    return { inviteLink: link };
  }

  /** Snapshot for the control-room panel. */
  @Get('dashboard')
  async dashboard(@Query('companyId') companyId: string) {
    if (!companyId || !Types.ObjectId.isValid(companyId)) return null;
    const cid = new Types.ObjectId(companyId);
    const [summary, entries, payments, payees, receipts, alerts, wallets] = await Promise.all([
      this.reports.build(cid),
      this.entries.find({ companyId: cid }).setOptions(ANY_COMPANY).sort({ createdAt: -1 }).limit(60).lean(),
      this.payments.find({ companyId: cid }).setOptions(ANY_COMPANY).sort({ createdAt: -1 }).limit(30).lean(),
      this.payees.find({ companyId: cid }).setOptions(ANY_COMPANY).lean(),
      this.receipts.find({ companyId: cid }).setOptions(ANY_COMPANY).sort({ createdAt: -1 }).limit(30).lean(),
      this.alerts.find({ companyId: cid }).setOptions(ANY_COMPANY).sort({ createdAt: -1 }).limit(20).lean(),
      this.ledger.wallets(cid),
    ]);
    const users = await this.dir.users.find({ companyId: cid }).setOptions(ANY_COMPANY).lean();
    const sites = await this.dir.sites.find({ companyId: cid }).setOptions(ANY_COMPANY).lean();
    const uname = (id: any) => users.find((u) => String(u._id) === String(id))?.name ?? null;
    const sname = (id: any) => sites.find((s) => String(s._id) === String(id))?.name ?? null;
    return {
      summary,
      wallets: wallets.map((w: any) => ({ ...w, engineer: uname(w.holderId), site: sname(w.siteId) })),
      entries: entries.map((e) => ({ ...e, site: sname(e.siteId), holder: uname(e.holderId), by: uname(e.createdBy) })),
      payments: payments.map((p) => ({ ...p, site: sname(p.siteId), by: uname(p.submittedBy) })),
      payees: payees.map((p) => ({ ...p, site: sname(p.siteId) })),
      receipts: receipts.map((r) => ({ ...r, site: sname(r.siteId), by: uname(r.loggedBy) })),
      alerts,
    };
  }

  @Post('run/:job')
  run(@Param('job') job: JobName, @Body() body: { companyId?: string }) {
    if (!['haazri-prompt', 'progress-prompt', 'daily-summary', 'pending-upi', 'rental-nudge', 'wage-sheet'].includes(job))
      throw new BadRequestException('unknown job');
    return this.scheduler.run(job, body?.companyId, true);
  }

  /** Pretend the user last messaged 25h ago, to test template fallback. */
  @Post('expire-window/:phone')
  async expire(@Param('phone') phone: string) {
    await this.dir.setState(normalizePhone(phone), { lastInboundAt: new Date(Date.now() - 25 * 3600_000) });
    this.events.emit({ type: 'data-changed' });
    return { ok: true };
  }

  @Post('reset')
  async reset() {
    this.destructiveGuard();
    // Demo requests from the website are real enquiries, not test data: keep them.
    for (const c of Object.values(this.conn.collections)) if (c.collectionName !== 'leads') await c.deleteMany({});
    this.events.emit({ type: 'data-changed' });
    return { ok: true };
  }

  /** Demo company matching the trial: Marbella, Jhatikara + Sector 57, two engineers, two dealers. */
  @Post('seed')
  async seed() {
    this.destructiveGuard();
    await this.reset();
    const { company, owner } = await this.dir.createCompany('919999000001', 'Harshit', 'Marbella Infra');
    const { site: jhatikara } = await this.dir.addSite(company._id, 'Jhatikara');
    const { site: s57 } = await this.dir.addSite(company._id, 'Sector 57');
    await this.dir.addSupervisor(company._id, 'Sunil', '919999000002', [jhatikara._id]);
    await this.dir.addSupervisor(company._id, 'Vikas', '919999000003', [jhatikara._id, s57._id]);
    await this.dir.upsertDealer(company._id, 'Rakesh Traders', '919999000004');
    await this.dir.upsertDealer(company._id, 'Shiv Shakti Building Material', '919999000005');
    await this.dir.setActiveSite('919999000002', jhatikara._id);
    this.events.emit({ type: 'data-changed' });
    return { ok: true, companyId: String(company._id), owner: owner.phone };
  }
}

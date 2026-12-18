import { BadRequestException, HttpException, HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import type { Lead as LeadDto } from '@octo/shared';
import type { Session } from '../auth/auth.service';
import { Wire } from '../common/wire';
import { config } from '../config';
import { MessagingService } from '../core/messaging.service';
import { ANY_COMPANY } from '../core/tenancy';
import { CompanyRepository, LeadRepository, UserRepository } from '../repositories';
import { Company, Lead, LEAD_STATUSES, LeadActivity, LeadStatus } from '../schemas';
import { LeadsService } from './leads.service';

const clip = (v: unknown, n: number) =>
  typeof v === 'string'
    ? v
        .replace(/[\u0000-\u001f]+/g, ' ')
        .trim()
        .slice(0, n) || null
    : null;
const WINDOW_MS = 60 * 60_000;
const MAX_PER_WINDOW = 5;
export const LEAD_STATUS_LABEL: Record<LeadStatus, string> = { NEW: 'New', CONTACTED: 'Contacted', DEMO: 'Demo done', WON: 'Won', LOST: 'Lost' };

/** 10-digit Indian mobile (with or without +91) → stored form 91XXXXXXXXXX, else null. */
function mobile(raw: unknown): string | null {
  const d = String(raw ?? '')
    .replace(/\D/g, '')
    .replace(/^91(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(d) ? `91${d}` : null;
}

/**
 * The sales pipeline the OCTO team works demo requests through (New → Contacted → Demo done →
 * Won / Lost) with a timeline of notes, calls and follow-ups. The team is alerted on WhatsApp
 * (LEADS_NOTIFY_PHONE, comma-separated) for each new request.
 */
@Injectable()
export class LeadsServiceImpl implements LeadsService {
  private readonly log = new Logger(LeadsServiceImpl.name);
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly leads: LeadRepository,
    private readonly companies: CompanyRepository,
    private readonly users: UserRepository,
    private readonly messaging: MessagingService,
  ) {}

  async submit(b: Record<string, unknown>, ip: string): Promise<{ ok: true }> {
    // Bots fill the hidden "website" field; accept silently, store nothing.
    if (clip(b?.website, 200)) return { ok: true };
    this.limit(ip);
    const lead = await this.save(b, 'Website form', clip(b?.source, 300));
    void this.notify(lead);
    return { ok: true };
  }

  list(status?: string): Promise<Wire<LeadDto[]>> {
    return this.leads.list(status && LEAD_STATUSES.includes(status as LeadStatus) ? (status as LeadStatus) : undefined);
  }

  async add(b: Record<string, unknown>, s: Session): Promise<Wire<LeadDto>> {
    return (await this.save(b, s.sub, clip(b?.source, 300) ?? 'Added by team')).toObject();
  }

  async update(id: string, b: { status?: string; followUpAt?: string | null; note?: string }, s: Session): Promise<Wire<LeadDto>> {
    const lead = await this.find(id);
    const add: LeadActivity[] = [];
    const $set: Partial<Lead> = {};
    if (b?.status && LEAD_STATUSES.includes(b.status as LeadStatus) && b.status !== lead.status) {
      $set.status = b.status as LeadStatus;
      add.push(this.act('STATUS', `${LEAD_STATUS_LABEL[lead.status]} → ${LEAD_STATUS_LABEL[b.status as LeadStatus]}`, s));
      // A closed lead needs no reminder.
      if (b.status === 'WON' || b.status === 'LOST') $set.followUpAt = null;
    }
    if (b && 'followUpAt' in b) {
      const at = b.followUpAt ? new Date(b.followUpAt) : null;
      if (at && isNaN(+at)) throw new BadRequestException('Bad follow-up date');
      $set.followUpAt = at;
      add.push(
        this.act(
          'FOLLOW_UP',
          at
            ? `Follow up on ${at.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}`
            : 'Follow-up cleared',
          s,
        ),
      );
    }
    if (typeof b?.note === 'string') $set.note = b.note.slice(0, 1000);
    return this.found(await this.leads.apply(lead._id, $set, add));
  }

  async addActivity(id: string, b: { kind?: string; text?: string }, s: Session): Promise<Wire<LeadDto>> {
    const lead = await this.find(id);
    const kind = b?.kind === 'CALL' ? 'CALL' : 'NOTE';
    const text = clip(b?.text, 1000);
    if (!text) throw new BadRequestException('Write something');
    const add = [this.act(kind, text, s)];
    const $set: Partial<Lead> = {};
    if (kind === 'CALL' && lead.status === 'NEW') {
      $set.status = 'CONTACTED';
      add.push(this.act('STATUS', 'New → Contacted', s));
    }
    return this.found(await this.leads.apply(lead._id, $set, add));
  }

  async convert(id: string, companyId: string | undefined, s: Session): Promise<Wire<LeadDto>> {
    const lead = await this.find(id);
    let company: Company | null = null;
    if (companyId) {
      if (!Types.ObjectId.isValid(companyId)) throw new BadRequestException();
      company = await this.companies.findById(companyId).lean();
    } else {
      // Same phone as an owner who already signed up on WhatsApp.
      const owner = await this.users.findOne({ phone: lead.phone, role: 'OWNER' }).setOptions(ANY_COMPANY).lean();
      if (owner) company = await this.companies.findById(owner.companyId).lean();
    }
    if (!company) throw new NotFoundException('No customer found for this lead. Pick one.');
    return this.found(
      await this.leads.apply(lead._id, { status: 'WON', companyId: company._id, followUpAt: null }, [
        this.act('CONVERTED', `Became customer: ${company.name}`, s),
      ]),
    );
  }

  private async save(b: Record<string, unknown>, by: string, source: string | null) {
    const name = clip(b?.name, 80);
    const phone = mobile(b?.phone);
    if (!name) throw new BadRequestException('Name is required');
    if (!phone) throw new BadRequestException('Enter a valid 10-digit mobile number');
    const utm: Record<string, string> = {};
    if (b?.utm && typeof b.utm === 'object') {
      for (const k of ['utm_source', 'utm_medium', 'utm_campaign']) {
        const v = clip((b.utm as any)[k], 80);
        if (v) utm[k] = v;
      }
    }
    return this.leads.create({
      name,
      phone,
      company: clip(b?.company, 120),
      city: clip(b?.city, 80),
      sites: clip(b?.sites, 20),
      role: clip(b?.role, 40),
      message: clip(b?.message, 1000),
      source,
      utm,
      activity: [{ at: new Date(), kind: 'CREATED', text: by === 'Website form' ? 'Requested a demo on the website' : 'Added by the team', by }],
    });
  }

  /** A lead deleted between reading and saving it: 404, not a 200 with an empty body. */
  private found<T>(lead: T | null): T {
    if (!lead) throw new NotFoundException('Lead not found');
    return lead;
  }

  private async find(id: string) {
    if (!Types.ObjectId.isValid(id)) throw new BadRequestException();
    const lead = await this.leads.findById(id).lean();
    if (!lead) throw new NotFoundException();
    return lead;
  }

  private act(kind: LeadActivity['kind'], text: string, s: Session): LeadActivity {
    return { at: new Date(), kind, text, by: s?.sub ?? 'admin' };
  }

  private limit(ip: string) {
    const now = Date.now();
    const recent = (this.hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
    if (recent.length >= MAX_PER_WINDOW) throw new HttpException('Too many requests', HttpStatus.TOO_MANY_REQUESTS);
    recent.push(now);
    this.hits.set(ip, recent);
    if (this.hits.size > 5000) this.hits.clear();
  }

  private async notify(l: Lead) {
    const to = (config.leadsNotifyPhone ?? '')
      .split(',')
      .map((p) => p.replace(/\D/g, ''))
      .filter((p) => p.length >= 10)
      .map((p) => (p.length === 10 ? `91${p}` : p));
    if (!to.length) return;
    const who = [l.name, l.company, l.city].filter(Boolean).join(', ');
    const text = `🆕 *Website demo request*\n${who}\n📞 +${l.phone}${l.sites ? `\n🏗️ Sites: ${l.sites}` : ''}${l.role ? ` · ${l.role}` : ''}${l.message ? `\n💬 ${l.message}` : ''}`;
    for (const phone of to) {
      try {
        await this.messaging.sendProactive(
          phone,
          { kind: 'text', text },
          { kind: 'template', name: 'octo_new_lead', language: 'en', params: [who, `+${l.phone}`, l.sites ?? '-'], preview: text },
        );
      } catch (e) {
        this.log.warn(`Lead alert to ${phone.slice(-4)} failed: ${e.message}`);
      }
    }
  }
}

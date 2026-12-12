import { BadRequestException, Body, Controller, Get, HttpCode, HttpException, HttpStatus, Logger, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Request } from 'express';
import { Model, Types } from 'mongoose';
import { AdminGuard } from '../auth/auth.guards';
import { MessagingService } from '../core/messaging.service';
import { Lead } from '../schemas';

const clip = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n) || null : null);
const WINDOW_MS = 60 * 60_000;
const MAX_PER_WINDOW = 5;

/**
 * Demo requests from the website's contact page. Saved for the admin console, and the team is
 * alerted on WhatsApp (LEADS_NOTIFY_PHONE, comma-separated) so a lead gets a call the same day.
 */
@Controller()
export class LeadsController {
  private readonly log = new Logger(LeadsController.name);
  private readonly hits = new Map<string, number[]>();

  constructor(
    @InjectModel('Lead') private readonly leads: Model<Lead>,
    private readonly messaging: MessagingService,
  ) {}

  @Post('leads')
  @HttpCode(201)
  async create(@Body() b: Record<string, unknown>, @Req() req: Request) {
    // Bots fill the hidden "website" field; accept silently, store nothing.
    if (clip(b?.website, 200)) return { ok: true };
    this.limit(req);
    const name = clip(b?.name, 80);
    const phone = String(b?.phone ?? '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
    if (!name) throw new BadRequestException('Name is required');
    if (!/^[6-9]\d{9}$/.test(phone)) throw new BadRequestException('Enter a valid 10-digit mobile number');
    const utm: Record<string, string> = {};
    if (b?.utm && typeof b.utm === 'object') {
      for (const k of ['utm_source', 'utm_medium', 'utm_campaign']) {
        const v = clip((b.utm as any)[k], 80);
        if (v) utm[k] = v;
      }
    }
    const lead = await this.leads.create({
      name,
      phone: `91${phone}`,
      company: clip(b?.company, 120),
      city: clip(b?.city, 80),
      sites: clip(b?.sites, 20),
      role: clip(b?.role, 40),
      message: clip(b?.message, 1000),
      source: clip(b?.source, 300),
      utm,
    });
    void this.notify(lead.toObject());
    return { ok: true };
  }

  @Get('admin/leads')
  @UseGuards(AdminGuard)
  list(@Query('status') status?: string) {
    const q = status && ['NEW', 'CONTACTED', 'WON', 'LOST'].includes(status) ? { status: status as Lead['status'] } : {};
    return this.leads.find(q).sort({ createdAt: -1 }).limit(500).lean();
  }

  @Patch('admin/leads/:id')
  @UseGuards(AdminGuard)
  async update(@Param('id') id: string, @Body() b: { status?: string; note?: string }) {
    if (!Types.ObjectId.isValid(id)) throw new BadRequestException();
    const $set: Partial<Lead> = {};
    if (b?.status && ['NEW', 'CONTACTED', 'WON', 'LOST'].includes(b.status)) $set.status = b.status as Lead['status'];
    if (typeof b?.note === 'string') $set.note = b.note.slice(0, 1000);
    return this.leads.findByIdAndUpdate(id, { $set }, { new: true }).lean();
  }

  private limit(req: Request) {
    const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim();
    const now = Date.now();
    const recent = (this.hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
    if (recent.length >= MAX_PER_WINDOW) throw new HttpException('Too many requests', HttpStatus.TOO_MANY_REQUESTS);
    recent.push(now);
    this.hits.set(ip, recent);
    if (this.hits.size > 5000) this.hits.clear();
  }

  private async notify(l: Lead) {
    const to = (process.env.LEADS_NOTIFY_PHONE ?? '')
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

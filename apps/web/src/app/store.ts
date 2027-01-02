import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { adminCtx, Auth } from './auth';
import { ChatMessage, DevInfo, LiveEvent, Person } from './models';
import type { BugReport, DevDirectory, MessageTraceDto } from '@octo/shared';

const ACTIVE_KEY = 'octo.admin.activePhone';

/** Admin console state: everyone's conversations (read-only), company data, control-room actions. */
@Injectable({ providedIn: 'root' })
export class Store {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);

  readonly info = signal<DevInfo | null>(null);
  readonly people = signal<Person[]>([]);
  readonly windows = signal<Record<string, string | null>>({});
  readonly companies = signal<{ id: string; name: string }[]>([]);
  readonly activePhone = signal<string | null>(localStorage.getItem(ACTIVE_KEY));
  readonly messages = signal<Record<string, ChatMessage[]>>({});
  readonly typing = signal<Record<string, boolean>>({});
  readonly unread = signal<Record<string, number>>({});
  readonly dashboard = signal<any>(null);
  readonly connected = signal(false);
  readonly showBrain = signal(localStorage.getItem('octo.brain') !== 'off');

  readonly activePerson = computed(() => this.people().find((p) => p.phone === this.activePhone()) ?? null);
  readonly activeMessages = computed(() => this.messages()[this.activePhone() ?? ''] ?? []);
  /** Company the console is scoped to (picked in the top bar; defaults to the first one). */
  readonly selectedCompanyId = signal<string | null>(localStorage.getItem('octo.admin.company'));
  readonly companyId = computed(() => {
    const sel = this.selectedCompanyId();
    if (sel && this.companies().some((c) => c.id === sel)) return sel;
    return this.companies()[0]?.id ?? null;
  });
  readonly company = computed(() => this.companies().find((c) => c.id === this.companyId()) ?? null);
  readonly dashboardLoading = signal(false);
  readonly lastUpdated = signal<Date | null>(null);

  private es?: EventSource;
  private refreshTimer?: ReturnType<typeof setTimeout>;

  get token() {
    return this.auth.adminToken ?? '';
  }

  async init() {
    this.connect();
    await Promise.all([this.loadInfo(), this.loadDirectory()]);
    const active = this.activePhone();
    if (!active || !this.people().some((p) => p.phone === active)) this.select(this.people()[0]?.phone ?? null);
    else await this.loadHistory(active);
    await this.loadDashboard();
  }

  destroy() {
    this.es?.close();
    this.es = undefined;
    clearInterval(this.pollTimer);
  }

  /** Last time anything arrived on the live stream (the server pings at once, then every 25s). */
  private lastEvent = 0;
  private pollTimer?: ReturnType<typeof setInterval>;
  private pollTicks = 0;
  private polling = false;

  private connect() {
    this.es?.close();
    this.lastEvent = 0;
    const es = (this.es = new EventSource(`/api/web/stream?token=${encodeURIComponent(this.token)}`));
    es.onopen = () => this.connected.set(true);
    es.onerror = () => {
      this.connected.set(false);
      // A refused stream (e.g. a proxy 502 while the server restarts) is not retried by the browser.
      if (es.readyState === EventSource.CLOSED && this.es === es) setTimeout(() => this.es === es && this.connect(), 3000);
    };
    es.onmessage = (ev) => {
      this.lastEvent = Date.now();
      this.onEvent(JSON.parse(ev.data) as LiveEvent);
    };
    clearInterval(this.pollTimer);
    this.pollTimer = setInterval(() => this.pollIfStale(), 3000);
  }

  /**
   * Fallback for when live events don't get through (some proxies and tunnels hold back event
   * streams): while the stream is silent past its ping interval, refetch the open chat, and
   * the directory and dashboard every few ticks.
   */
  private async pollIfStale() {
    if (this.polling || document.hidden || Date.now() - this.lastEvent < 35_000) return;
    this.polling = true;
    try {
      const phone = this.activePhone();
      if (phone && this.messages()[phone]) {
        const known = new Map(this.messages()[phone].map((m) => [m.id, m.status]));
        const list = await this.get<ChatMessage[]>('/api/web/messages', { limit: '50', ...(phone.startsWith('g:') ? { conv: phone } : { phone }) });
        for (const m of list) if (!known.has(m.id) || known.get(m.id) !== m.status) this.upsertMessage(m);
      }
      if (++this.pollTicks % 5 === 0) await Promise.all([this.loadDirectory(), this.loadDashboard()]);
    } catch {
      /* try again next tick */
    } finally {
      this.polling = false;
    }
  }

  private onEvent(e: LiveEvent) {
    switch (e.type) {
      case 'message':
        this.upsertMessage(e.message);
        if (!this.people().some((p) => p.phone === e.message.phone)) this.scheduleRefresh();
        if (!e.receipt && e.message.phone !== this.activePhone()) {
          this.unread.update((u) => ({ ...u, [e.message.phone]: (u[e.message.phone] ?? 0) + 1 }));
        }
        if (e.message.direction === 'in') this.windows.update((w) => ({ ...w, [e.message.phone]: e.message.createdAt }));
        break;
      case 'typing':
        this.typing.update((t) => ({ ...t, [e.phone]: e.on }));
        break;
      case 'data-changed':
        this.scheduleRefresh();
        break;
    }
  }

  private scheduleRefresh() {
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      this.loadDirectory();
      this.loadDashboard();
    }, 300);
  }

  private upsertMessage(m: ChatMessage) {
    this.messages.update((all) => {
      const list = all[m.phone];
      if (!list) return all; // not loaded yet; fetched on select
      const i = list.findIndex((x) => x.id === m.id);
      const next = i >= 0 ? list.map((x, k) => (k === i ? { ...x, ...m } : x)) : [...list, m];
      return { ...all, [m.phone]: next };
    });
  }

  private get<T>(url: string, params?: Record<string, string>) {
    return firstValueFrom(this.http.get<T>(url, { params, ...adminCtx() }));
  }

  private post<T>(url: string, body: any = {}) {
    return firstValueFrom(this.http.post<T>(url, body, adminCtx()));
  }

  /** One inbound message as a plain-text bug report (admin "Copy bug report"). */
  bugReport(messageLogId: string) {
    return this.get<BugReport>(`/api/admin/bug-report/${messageLogId}`);
  }

  /** What happened to one inbound message, step by step (null when it has no trace yet). */
  trace(messageLogId: string) {
    return this.get<MessageTraceDto | null>(`/api/admin/traces/message/${messageLogId}`);
  }

  async loadInfo() {
    this.info.set(await this.get<DevInfo>('/api/admin/info'));
  }

  async loadDirectory() {
    const d = await this.get<DevDirectory>('/api/admin/directory');
    const order = { OWNER: 0, SUPERVISOR: 1, TRADE: 2, GROUP: 3, DEALER: 4, UNKNOWN: 5 } as const;
    this.people.set(d.people.sort((a, b) => a.company.localeCompare(b.company) || order[a.role] - order[b.role] || a.name.localeCompare(b.name)));
    this.windows.set(d.windows);
    this.companies.set(d.companies);
  }

  async loadHistory(phone: string) {
    const list = await this.get<ChatMessage[]>('/api/web/messages', phone.startsWith('g:') ? { conv: phone } : { phone });
    this.messages.update((all) => ({ ...all, [phone]: list }));
  }

  async loadDashboard() {
    const id = this.companyId();
    if (!id) return this.dashboard.set(null);
    this.dashboardLoading.set(true);
    try {
      this.dashboard.set(await this.get<any>('/api/admin/dashboard', { companyId: id }));
      this.lastUpdated.set(new Date());
    } finally {
      this.dashboardLoading.set(false);
    }
  }

  setCompany(id: string) {
    this.selectedCompanyId.set(id);
    localStorage.setItem('octo.admin.company', id);
    this.dashboard.set(null);
    this.loadDashboard();
  }

  select(phone: string | null) {
    this.activePhone.set(phone);
    if (phone) {
      localStorage.setItem(ACTIVE_KEY, phone);
      this.unread.update((u) => ({ ...u, [phone]: 0 }));
      this.loadHistory(phone);
    } else localStorage.removeItem(ACTIVE_KEY);
  }

  /** Creates a real WhatsApp group (Groups API) for the selected company. */
  async createWhatsAppGroup(name: string, siteName: string | null) {
    const res = await this.post<{ id: string; requestId?: string }>('/api/admin/groups/whatsapp', { companyId: this.companyId(), name, siteName });
    await this.loadDirectory();
    return res;
  }

  async fetchInviteLink(groupKey: string) {
    const res = await this.post<{ inviteLink: string }>(`/api/admin/groups/${groupKey.slice(2)}/invite-link`);
    await this.loadDirectory();
    return res.inviteLink;
  }

  /** Opens the user chat for `phone` in a new tab, logged in as that person. */
  async openAs(phone: string) {
    const tab = window.open('about:blank', '_blank');
    const { token } = await this.post<{ token: string }>('/api/auth/impersonate', { phone });
    if (tab) tab.location.href = `/chat#token=${encodeURIComponent(token)}`;
  }

  async seed() {
    await this.post('/api/admin/seed');
    this.messages.set({});
    await this.loadDirectory();
    const owner = this.people().find((p) => p.phone === '919999000001');
    if (owner) this.setCompany(owner.companyId);
    this.select('919999000001');
  }

  async reset() {
    await this.post('/api/admin/reset');
    this.messages.set({});
    await this.loadDirectory();
    this.select(this.people()[0]?.phone ?? null);
    await this.loadDashboard();
  }

  runJob(job: 'haazri-prompt' | 'progress-prompt' | 'pending-upi' | 'daily-summary' | 'rental-nudge' | 'onboarding') {
    return this.post<{ sent: number }>(`/api/admin/run/${job}`, { companyId: this.companyId() });
  }

  async expireWindow(phone: string) {
    await this.post(`/api/admin/expire-window/${phone}`);
    await this.loadDirectory();
  }

  toggleBrain() {
    this.showBrain.update((v) => !v);
    localStorage.setItem('octo.brain', this.showBrain() ? 'on' : 'off');
  }

  windowOpen(phone: string): boolean {
    const at = this.windows()[phone];
    return !!at && Date.now() - new Date(at).getTime() < 24 * 3600_000;
  }

  logout() {
    this.destroy();
    this.auth.adminToken = null;
    this.router.navigateByUrl('/admin/login');
  }
}

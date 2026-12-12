import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Auth } from './auth';
import { ChatMessage, LiveEvent, Role } from './models';

export interface Me {
  kind: 'user';
  phone: string;
  name: string | null;
  role: Role;
  company: string;
  sites: string[];
  via: string;
  aiEngine: string;
  aiReadsImages: boolean;
}

export interface GroupMember {
  phone: string;
  name: string;
  role: Role;
}

/** One row of the chat list: the 1:1 chat with OCTO or a group OCTO is in. */
export interface ChatSummary {
  key: string;
  kind: 'direct' | 'group';
  id?: string;
  name: string;
  site?: string | null;
  members?: GroupMember[];
  last: ChatMessage | null;
}

export interface OutgoingMessage {
  text?: string;
  file?: Blob;
  filename?: string;
  interactive?: { id: string; title: string };
  transcriptHint?: string;
  forwarded?: boolean;
  contact?: { name: string; phone: string };
  location?: { latitude: number; longitude: number };
}

/** State for the phone-login chat: this person's 1:1 chat with OCTO plus their group chats. */
@Injectable({ providedIn: 'root' })
export class ChatStore {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);

  readonly me = signal<Me | null>(null);
  readonly chats = signal<ChatSummary[]>([]);
  readonly sites = signal<{ id: string; name: string }[]>([]);
  /** Conversation key on screen (phone or g:<id>); null = the chat list. */
  readonly active = signal<string | null>(null);
  readonly threads = signal<Record<string, ChatMessage[]>>({});
  readonly typingBy = signal<Record<string, boolean>>({});
  readonly unread = signal<Record<string, number>>({});
  readonly connected = signal(false);
  private es?: EventSource;
  private refreshTimer?: ReturnType<typeof setTimeout>;
  /** Last time anything arrived on the live stream (the server pings at once, then every 25s). */
  private lastEvent = 0;
  private pollTimer?: ReturnType<typeof setInterval>;
  private pollTicks = 0;
  private polling = false;

  readonly activeChat = computed(() => this.chats().find((c) => c.key === this.active()) ?? null);
  readonly messages = computed(() => this.threads()[this.active() ?? ''] ?? []);
  readonly typing = computed(() => !!this.typingBy()[this.active() ?? '']);
  readonly isGroup = computed(() => this.activeChat()?.kind === 'group');

  get token() {
    return this.auth.userToken ?? '';
  }

  async login(phone: string) {
    const res = await firstValueFrom(this.http.post<{ token: string; phone: string }>('/api/auth/phone/login', { phone }));
    this.auth.userToken = res.token;
  }

  async init() {
    this.threads.set({});
    await this.refreshMe();
    await this.loadChats();
    this.connect();
    await this.open(this.me()!.phone);
  }

  async refreshMe() {
    this.me.set(await firstValueFrom(this.http.get<Me>('/api/auth/me')));
  }

  async loadChats() {
    const res = await firstValueFrom(this.http.get<{ chats: ChatSummary[]; sites: { id: string; name: string }[] }>('/api/web/chats'));
    this.chats.set(res.chats);
    this.sites.set(res.sites);
  }

  /** Shows a conversation (loading its history the first time). */
  async open(key: string | null) {
    this.active.set(key);
    if (!key) return;
    this.unread.update((u) => ({ ...u, [key]: 0 }));
    if (this.threads()[key]) return;
    const params = key.startsWith('g:') ? { conv: key } : undefined;
    const list = await firstValueFrom(this.http.get<ChatMessage[]>('/api/web/messages', { params }));
    this.threads.update((t) => ({ ...t, [key]: list }));
  }

  private connect() {
    this.es?.close();
    this.lastEvent = 0;
    const es = (this.es = new EventSource(`/api/web/stream?token=${encodeURIComponent(this.token)}`));
    es.onopen = () => this.connected.set(true);
    es.onerror = () => {
      this.connected.set(false);
      // The browser retries by itself unless the stream was refused (e.g. a proxy 502 while the
      // server restarts); then it gives up, so reconnect ourselves.
      if (es.readyState === EventSource.CLOSED && this.es === es) setTimeout(() => this.es === es && this.connect(), 3000);
    };
    clearInterval(this.pollTimer);
    this.pollTimer = setInterval(() => this.pollIfStale(), 2500);
    es.onmessage = (ev) => {
      this.lastEvent = Date.now();
      const e = JSON.parse(ev.data) as LiveEvent;
      if (e.type === 'message') this.onMessage(e.message);
      if (e.type === 'typing') {
        this.typingBy.update((t) => ({ ...t, [e.phone]: e.on }));
        // Onboarding or an "add supervisor" can change who this number is.
        if (!e.on && (this.me()?.role === 'UNKNOWN' || this.me()?.role === 'OWNER')) this.refreshMe();
      }
      if (e.type === 'data-changed') this.scheduleRefresh();
    };
  }

  /**
   * Fallback for when live events don't get through (some proxies and tunnels hold back
   * event streams): while the stream has been silent past its ping interval, fetch the open
   * chat every few seconds and the chat list every few ticks.
   */
  private async pollIfStale() {
    if (this.polling || document.hidden || Date.now() - this.lastEvent < 35_000) return;
    this.polling = true;
    try {
      const key = this.active();
      if (key && this.threads()[key]) {
        const params: Record<string, string> = { limit: '50', ...(key.startsWith('g:') ? { conv: key } : {}) };
        const list = await firstValueFrom(this.http.get<ChatMessage[]>('/api/web/messages', { params }));
        const known = new Map((this.threads()[key] ?? []).map((m) => [m._id, m.status]));
        for (const m of list) if (known.get(m._id) !== m.status || !known.has(m._id)) this.onMessage(m);
      }
      if (++this.pollTicks % 4 === 0) {
        await this.loadChats();
        if (this.me()?.role === 'UNKNOWN') await this.refreshMe();
      }
    } catch {
      /* offline for a moment; try again next tick */
    } finally {
      this.polling = false;
    }
  }

  private scheduleRefresh() {
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => this.loadChats(), 400);
  }

  private onMessage(m: ChatMessage) {
    const key = m.phone;
    this.threads.update((t) => {
      const list = t[key];
      if (!list) return t;
      const i = list.findIndex((x) => x._id === m._id);
      return { ...t, [key]: i >= 0 ? list.map((x, k) => (k === i ? { ...x, ...m } : x)) : [...list, m] };
    });
    if (!this.chats().some((c) => c.key === key)) this.scheduleRefresh();
    this.chats.update((cs) => cs.map((c) => (c.key === key ? { ...c, last: { ...(c.last ?? {}), ...m } as ChatMessage } : c)));
    const mine = m.direction === 'in' && (m.meta?.from ?? m.phone) === this.me()?.phone;
    if (key !== this.active() && !mine && m.status !== 'read') this.unread.update((u) => ({ ...u, [key]: (u[key] ?? 0) + 1 }));
  }

  async send(msg: OutgoingMessage) {
    const key = this.active() ?? this.me()?.phone ?? '';
    const fd = new FormData();
    fd.set('clientId', crypto.randomUUID());
    if (key.startsWith('g:')) fd.set('groupId', key.slice(2));
    if (msg.text) fd.set('text', msg.text);
    if (msg.transcriptHint) fd.set('transcriptHint', msg.transcriptHint);
    if (msg.interactive) {
      fd.set('interactiveId', msg.interactive.id);
      fd.set('interactiveTitle', msg.interactive.title);
    }
    if (msg.forwarded) fd.set('forwarded', 'true');
    if (msg.contact) {
      fd.set('contactName', msg.contact.name);
      fd.set('contactPhone', msg.contact.phone);
    }
    if (msg.location) {
      fd.set('latitude', String(msg.location.latitude));
      fd.set('longitude', String(msg.location.longitude));
    }
    if (msg.file) fd.set('file', msg.file, msg.filename ?? 'file');
    const res = await firstValueFrom(this.http.post<{ accepted: boolean; message: ChatMessage }>('/api/web/messages', fd));
    if (res.message) this.onMessage(res.message);
  }

  async createGroup(name: string, siteId: string | null, members: string[]) {
    const res = await firstValueFrom(this.http.post<{ id: string; key: string }>('/api/web/groups', { name, siteId, members }));
    await this.loadChats();
    await this.open(res.key);
  }

  async addMembers(groupId: string, phones: string[]) {
    await firstValueFrom(this.http.post(`/api/web/groups/${groupId}/members`, { phones }));
    await this.loadChats();
  }

  async leaveGroup(groupId: string) {
    await firstValueFrom(this.http.post(`/api/web/groups/${groupId}/leave`, {}));
    this.threads.update((t) => {
      const { [`g:${groupId}`]: _, ...rest } = t;
      return rest;
    });
    await this.loadChats();
    this.active.set(null);
  }

  logout() {
    this.es?.close();
    this.es = undefined;
    clearInterval(this.pollTimer);
    this.auth.userToken = null;
    this.me.set(null);
    this.threads.set({});
    this.chats.set([]);
    this.router.navigateByUrl('/login');
  }

  destroy() {
    this.es?.close();
    this.es = undefined;
    clearInterval(this.pollTimer);
  }
}

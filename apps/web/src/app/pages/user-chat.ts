import { Component, computed, effect, ElementRef, inject, OnDestroy, OnInit, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Bubble } from '../bubble';
import { ChatStore, ChatSummary } from '../chat-store';
import { Composer } from '../composer';
import { Button, ChatMessage, ROLE_LABEL } from '../models';
import { initials, timeLabel } from '../wa-format';

/**
 * WhatsApp-style simulator for one phone: a chat list (1:1 with OCTO + groups), the open
 * thread, and group creation. Groups behave like WhatsApp groups with OCTO as a member.
 */
@Component({
  selector: 'octo-user-chat',
  imports: [Bubble, Composer, FormsModule],
  host: { class: 'o-sim' },
  templateUrl: './user-chat.html',
  styleUrl: './user-chat.scss',
})
export class UserChat implements OnInit, OnDestroy {
  readonly store = inject(ChatStore);
  readonly roleLabel = ROLE_LABEL;
  readonly initials = initials;
  readonly time = timeLabel;
  readonly sheet = signal<ChatMessage | null>(null);
  readonly menu = signal(false);
  readonly newGroup = signal(false);
  readonly info = signal(false);
  readonly busy = signal(false);
  readonly formError = signal('');
  gName = '';
  gSite: string | null = null;
  gMembers = '';
  addPhone = '';
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');

  /** Phone → display name, for sender labels in group threads. */
  private readonly names = computed(() => {
    const map = new Map<string, string>();
    for (const c of this.store.chats()) for (const m of c.members ?? []) map.set(m.phone, m.name);
    return map;
  });

  constructor() {
    effect(() => {
      this.store.messages();
      this.store.typing();
      const el = this.scroller()?.nativeElement;
      if (el) setTimeout(() => (el.scrollTop = el.scrollHeight), 0);
    });
  }

  ngOnInit() {
    this.store.init();
  }

  ngOnDestroy() {
    this.store.destroy();
  }

  theirs(m: ChatMessage) {
    return this.store.isGroup() && m.direction === 'in' && m.meta?.from !== this.store.me()?.phone;
  }

  senderOf(m: ChatMessage): string | null {
    if (!this.store.isGroup()) return null;
    if (m.direction === 'out') return 'OCTO';
    if (m.meta?.from === this.store.me()?.phone) return null;
    return m.meta?.senderName ?? this.names().get(m.meta?.from) ?? `+${m.meta?.from}`;
  }

  memberLine(c: ChatSummary) {
    const names = (c.members ?? []).map((p) => (p.phone === this.store.me()?.phone ? 'You' : p.name.split(' ')[0]));
    return ['OCTO', ...names].join(', ');
  }

  preview(c: ChatSummary) {
    const m = c.last;
    if (!m) return c.kind === 'group' ? (c.site ? `📍 ${c.site}` : 'Group with OCTO') : 'Say Hi to OCTO';
    const who =
      m.direction === 'out'
        ? c.kind === 'group'
          ? 'OCTO: '
          : ''
        : m.meta?.from && m.meta.from !== this.store.me()?.phone
          ? `${m.meta?.senderName ?? ''}: `
          : 'You: ';
    const body = m.text || (m.type === 'audio' ? '🎤 Voice note' : m.type === 'image' ? '📷 Photo' : m.type === 'document' ? '📄 Document' : m.type);
    return who + body.replace(/\*/g, '').split('\n')[0];
  }

  openNewGroup() {
    this.formError.set('');
    this.gName = '';
    this.gSite = this.store.sites().length === 1 ? this.store.sites()[0].id : null;
    this.gMembers = '';
    this.newGroup.set(true);
  }

  async create() {
    const name = this.gName.trim();
    if (!name) return this.formError.set('Group name required');
    const members = this.gMembers
      .split(/[\s,;]+/)
      .map((x) => x.replace(/\D/g, ''))
      .filter((x) => x.length >= 10);
    await this.guard(async () => {
      await this.store.createGroup(name, this.gSite, members);
      this.newGroup.set(false);
    });
  }

  async add(c: ChatSummary) {
    const p = this.addPhone.replace(/\D/g, '');
    if (p.length < 10) return this.formError.set('Enter a 10-digit phone number');
    await this.guard(async () => {
      await this.store.addMembers(c.id!, [p]);
      this.addPhone = '';
    });
  }

  async leave(c: ChatSummary) {
    await this.guard(async () => {
      await this.store.leaveGroup(c.id!);
      this.info.set(false);
    });
  }

  private async guard(fn: () => Promise<void>) {
    this.formError.set('');
    this.busy.set(true);
    try {
      await fn();
    } catch (e: any) {
      this.formError.set(e?.error?.message ?? e?.message ?? String(e));
    } finally {
      this.busy.set(false);
    }
  }

  tap(b: Button) {
    this.store.send({ interactive: b });
  }

  pick(r: { id: string; title: string }) {
    this.sheet.set(null);
    this.store.send({ interactive: { id: r.id, title: r.title } });
  }

  logout() {
    this.store.logout();
  }
}

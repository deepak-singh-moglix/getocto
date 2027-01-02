import { Component, effect, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { Bubble } from './bubble';
import type { MessageTraceDto } from '@octo/shared';
import { ChatMessage, Person, ROLE_LABEL } from './models';
import { Store } from './store';
import { copyText } from './ui/clipboard';
import { initials } from './wa-format';

@Component({
  selector: 'octo-chat',
  imports: [Bubble],
  templateUrl: './chat.html',
  styleUrl: './chat.scss',
})
export class Chat {
  readonly store = inject(Store);
  /** Shows a back arrow on phones (conversation monitor: list → chat → back). */
  readonly backable = input(false);
  readonly back = output<void>();
  readonly roleLabel = ROLE_LABEL;
  readonly initials = initials;
  readonly sheet = signal<ChatMessage | null>(null);
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');

  constructor() {
    // Keep the newest message in view.
    effect(() => {
      this.store.activeMessages();
      this.store.typing();
      const el = this.scroller()?.nativeElement;
      if (el) queueMicrotask(() => setTimeout(() => (el.scrollTop = el.scrollHeight), 0));
    });
  }

  readonly hint = signal('');
  /** The trace panel: loading, the trace, or "none yet" for messages from before tracing. */
  readonly traceView = signal<{ msg: ChatMessage; trace?: MessageTraceDto | null; loading: boolean } | null>(null);

  async openTrace(msg: ChatMessage) {
    this.traceView.set({ msg, loading: true });
    this.reportText.set(null);
    this.reportState.set('idle');
    try {
      const trace = await this.store.trace(msg.id);
      if (this.traceView()?.msg === msg) this.traceView.set({ msg, trace, loading: false });
    } catch {
      this.traceView.set({ msg, trace: null, loading: false });
    }
  }

  /** "Copy bug report" in the trace panel: idle, fetching, or copied. */
  readonly reportState = signal<'idle' | 'busy' | 'done'>('idle');
  /** A report the browser would not copy, shown to select by hand. */
  readonly reportText = signal<string | null>(null);

  async copyReport(msg: ChatMessage) {
    this.reportState.set('busy');
    this.reportText.set(null);
    try {
      const { text } = await this.store.bugReport(msg.id);
      if (await copyText(text)) {
        this.reportState.set('done');
        setTimeout(() => this.reportState.set('idle'), 2500);
        return;
      }
      this.reportText.set(text);
    } catch (e: any) {
      this.hint.set(e?.error?.message ?? 'Could not build the bug report');
      setTimeout(() => this.hint.set(''), 4000);
    }
    this.reportState.set('idle');
  }

  /** 840 → "840 ms", 2300 → "2.3 s". */
  dur(ms: number | null | undefined) {
    if (ms == null) return '';
    return Math.abs(ms) < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
  }

  memberNames(p: Person) {
    const names = (p.members ?? []).map((m) => m.name.split(' ')[0]);
    return names.length ? `OCTO, ${names.join(', ')}` : 'members join via invite link';
  }

  async invite(key: string) {
    try {
      await this.store.fetchInviteLink(key);
    } catch (e: any) {
      this.hint.set(e?.error?.message ?? 'Could not fetch invite link');
      setTimeout(() => this.hint.set(''), 4000);
    }
  }

  /** Admin view is read-only: replies happen in the user chat. */
  readonly() {
    this.sheet.set(null);
    this.hint.set('Read-only here. Use "Open chat as…" to reply as this person.');
    setTimeout(() => this.hint.set(''), 3000);
  }
}

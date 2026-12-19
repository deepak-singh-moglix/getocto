import { Component, effect, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { Bubble } from './bubble';
import { ChatMessage, Person, ROLE_LABEL } from './models';
import { Store } from './store';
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

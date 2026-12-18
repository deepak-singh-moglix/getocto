import { Component, effect, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { Bubble } from './bubble';
import { ChatMessage, Person, ROLE_LABEL } from './models';
import { Store } from './store';
import { initials } from './wa-format';

@Component({
  selector: 'octo-chat',
  imports: [Bubble],
  template: `
    @if (store.activePerson(); as p) {
      <header class="head">
        @if (backable()) {
          <button class="back" aria-label="Back to conversations" (click)="back.emit()">←</button>
        }
        <span class="avatar" [attr.data-role]="p.role">{{ initials(p.name) }}</span>
        <div class="who">
          <div class="name">
            {{ p.name }} <span class="as">{{ p.role === 'GROUP' ? '· group with OCTO' : '→ chatting with OCTO' }}</span>
          </div>
          <div class="sub">
            @if (store.typing()[p.phone]) {
              <span class="typing">OCTO is typing…</span>
            } @else if (p.role === 'GROUP') {
              {{ p.channel === 'whatsapp' ? 'WhatsApp group' : 'Simulator group' }}
              @if (p.sites.length) {
                · 📍 {{ p.sites[0] }}
              }
              · {{ memberNames(p) }}
            } @else {
              {{ roleLabel[p.role] }} · +{{ p.phone }}
              @if (p.sites.length) {
                · {{ p.sites.join(', ') }}
              }
            }
          </div>
        </div>
        @if (p.role === 'GROUP' && p.channel === 'whatsapp') {
          <div class="window open">
            @if (p.inviteLink) {
              <a [href]="p.inviteLink" target="_blank">Invite link ↗</a>
            } @else if (p.externalId) {
              <button (click)="invite(p.phone)">Get invite link</button>
            } @else {
              waiting for Meta…
            }
          </div>
        } @else if (p.role !== 'GROUP') {
          <div class="window" [class.open]="store.windowOpen(p.phone)">
            {{ store.windowOpen(p.phone) ? '24h window open' : 'Window closed → templates' }}
            @if (store.windowOpen(p.phone)) {
              <button (click)="store.expireWindow(p.phone)" title="Pretend the last message was 25h ago">expire</button>
            }
          </div>
        }
      </header>

      <div class="scroll" #scroller>
        <div class="day">Monitoring {{ p.name }} ↔ OCTO. Same bot logic WhatsApp will use.</div>
        @for (m of store.activeMessages(); track m._id) {
          <octo-bubble
            [msg]="m"
            [brain]="store.showBrain()"
            [token]="store.token"
            [sender]="p.role === 'GROUP' ? (m.direction === 'out' ? 'OCTO' : (m.meta?.senderName ?? '+' + m.meta?.from)) : null"
            (tap)="readonly()"
            (openList)="sheet.set($event)"
          />
        }
        @if (store.typing()[p.phone]) {
          <div class="dots"><span></span><span></span><span></span></div>
        }
      </div>

      <footer class="ro">
        @if (p.role === 'GROUP') {
          <span>👁️ Read-only view of the group. Open it as a member to post.</span>
          @for (mem of (p.members ?? []).slice(0, 3); track mem.phone) {
            <button (click)="store.openAs(mem.phone)">As {{ mem.name }} ↗</button>
          }
        } @else {
          <span>👁️ Read-only view of {{ p.name }}'s chat.</span>
          <button (click)="store.openAs(p.phone)">Open chat as {{ p.name }} ↗</button>
        }
      </footer>

      @if (hint()) {
        <div class="toast">{{ hint() }}</div>
      }
      @if (sheet(); as s) {
        <div class="backdrop" (click)="sheet.set(null)">
          <div class="sheet" (click)="$event.stopPropagation()">
            <div class="sheet-head">
              <button (click)="sheet.set(null)">✕</button>
              <b>{{ s.payload?.buttonLabel }}</b>
            </div>
            @for (sec of s.payload?.sections ?? []; track sec.title) {
              <div class="sec">{{ sec.title }}</div>
              @for (r of sec.rows; track r.id) {
                <button class="opt" (click)="readonly()">
                  <span>{{ r.title }}</span>
                  @if (r.description) {
                    <small>{{ r.description }}</small>
                  }
                </button>
              }
            }
          </div>
        </div>
      }
    } @else {
      <div class="placeholder">
        <img class="big" src="/favicon.svg" alt="OCTO" />
        <h2>Conversation monitor</h2>
        <p>Pick someone on the left to see their WhatsApp thread with OCTO. Load the demo company from Operations if the list is empty.</p>
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
      position: relative;
      background: var(--wall);
      color: var(--ink);
    }
    .head {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 16px;
      background: var(--panel-2);
      border-bottom: 1px solid var(--line);
    }
    .avatar {
      width: 40px;
      height: 40px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      color: #fff;
      font-weight: 700;
      background: #94a3b8;
      flex: none;
    }
    .avatar[data-role='OWNER'] {
      background: #0f766e;
    }
    .avatar[data-role='SUPERVISOR'] {
      background: #2563eb;
    }
    .avatar[data-role='DEALER'] {
      background: #b45309;
    }
    .avatar[data-role='GROUP'] {
      background: #0d9488;
    }
    .window a {
      color: inherit;
      font-weight: 600;
    }
    .who {
      flex: 1;
      min-width: 0;
    }
    .name {
      font-weight: 600;
    }
    .as {
      font-weight: 400;
      font-size: 12px;
      color: var(--muted);
    }
    .sub {
      font-size: 12.5px;
      color: var(--muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .typing {
      color: var(--brand);
    }
    .window {
      font-size: 11.5px;
      padding: 4px 10px;
      border-radius: 12px;
      background: #fee2e2;
      color: #991b1b;
      display: flex;
      gap: 6px;
      align-items: center;
      white-space: nowrap;
    }
    .window.open {
      background: #dcfce7;
      color: #166534;
    }
    .window button {
      border: 0;
      background: rgba(0, 0, 0, 0.08);
      border-radius: 8px;
      font-size: 11px;
      cursor: pointer;
      padding: 1px 6px;
    }
    .back {
      display: none;
      border: 0;
      background: transparent;
      font-size: 22px;
      line-height: 1;
      width: 36px;
      height: 36px;
      border-radius: 10px;
      cursor: pointer;
      color: inherit;
      flex: none;
    }
    @media (max-width: 760px) {
      .back {
        display: grid;
        place-items: center;
        margin-left: -6px;
      }
      .head {
        flex-wrap: wrap;
        gap: 8px 10px;
        padding: 8px 10px;
      }
      .avatar {
        width: 34px;
        height: 34px;
      }
      .as {
        display: none;
      }
      .window {
        white-space: normal;
      }
      .scroll {
        padding: 12px 10px;
      }
    }
    .scroll {
      flex: 1;
      overflow-y: auto;
      padding: 16px 6% 12px;
      display: flex;
      flex-direction: column;
    }
    .day {
      align-self: center;
      background: #fff8c5;
      color: #6b5d00;
      font-size: 12px;
      padding: 5px 12px;
      border-radius: 8px;
      margin-bottom: 12px;
      box-shadow: 0 1px 0.5px rgba(0, 0, 0, 0.1);
      text-align: center;
    }
    .dots {
      align-self: flex-start;
      background: var(--bubble-out);
      border-radius: 8px;
      padding: 10px 12px;
      display: flex;
      gap: 4px;
      box-shadow: 0 1px 0.5px rgba(0, 0, 0, 0.13);
    }
    .dots span {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #94a3b8;
      animation: bounce 1.2s infinite;
    }
    .dots span:nth-child(2) {
      animation-delay: 0.15s;
    }
    .dots span:nth-child(3) {
      animation-delay: 0.3s;
    }
    @keyframes bounce {
      0%,
      60%,
      100% {
        transform: none;
        opacity: 0.5;
      }
      30% {
        transform: translateY(-4px);
        opacity: 1;
      }
    }
    .backdrop {
      position: absolute;
      inset: 0;
      background: rgba(0, 0, 0, 0.35);
      display: flex;
      align-items: flex-end;
      justify-content: center;
      z-index: 20;
    }
    .sheet {
      background: var(--panel);
      color: var(--ink);
      width: min(440px, 100%);
      border-radius: 14px 14px 0 0;
      padding-bottom: 12px;
      max-height: 70%;
      overflow-y: auto;
    }
    .sheet-head {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 14px 16px;
      border-bottom: 1px solid var(--line);
    }
    .sheet-head button {
      border: 0;
      background: transparent;
      font-size: 16px;
      cursor: pointer;
    }
    .sec {
      padding: 10px 16px 4px;
      color: var(--brand);
      font-size: 13px;
      font-weight: 600;
    }
    .opt {
      display: grid;
      width: 100%;
      text-align: left;
      padding: 12px 16px;
      border: 0;
      border-bottom: 1px solid var(--line-soft);
      background: transparent;
      font: inherit;
      cursor: pointer;
    }
    .opt:hover {
      background: var(--hover);
    }
    .opt small {
      color: var(--muted);
    }
    .ro {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 16px;
      background: var(--panel-2);
      border-top: 1px solid var(--line);
      font-size: 13px;
      color: var(--muted);
    }
    .ro span {
      flex: 1;
    }
    .ro button {
      border: 0;
      background: var(--brand);
      color: #fff;
      border-radius: 18px;
      padding: 8px 14px;
      font: inherit;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
    }
    .toast {
      position: absolute;
      bottom: 70px;
      left: 50%;
      transform: translateX(-50%);
      background: #111827;
      color: #fff;
      padding: 8px 14px;
      border-radius: 8px;
      font-size: 13px;
      z-index: 25;
    }
    .placeholder {
      margin: auto;
      text-align: center;
      color: var(--muted);
      max-width: 360px;
    }
    .placeholder .big {
      width: 72px;
      height: 72px;
      display: block;
      margin: 0 auto 8px;
      opacity: 0.9;
    }
  `,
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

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
  template: `
    <div class="phone">
      @if (store.active() === null) {
        <!-- ───────── Chat list ───────── -->
        <header>
          <div class="who">
            <div class="name list-title">Chats</div>
            <div class="sub">{{ store.me()?.name ?? 'New number' }} · +{{ store.me()?.phone }}</div>
          </div>
          <button class="menu-btn" (click)="menu.set(!menu())" title="Menu">⋮</button>
          @if (menu()) {
            <div class="menu">
              @if (store.me(); as me) {
                <div class="me">
                  <b>{{ me.name ?? 'New number' }}</b>
                  <span>+{{ me.phone }} · {{ roleLabel[me.role] }}</span>
                  @if (me.company) {
                    <span>{{ me.company }}</span>
                  }
                </div>
              }
              <button (click)="logout()">Log out</button>
            </div>
          }
        </header>
        <div class="list" (click)="menu.set(false)">
          @for (c of store.chats(); track c.key) {
            <button class="row" (click)="store.open(c.key)">
              @if (c.kind === 'direct') {
                <img class="avatar" src="/favicon.svg" alt="OCTO" />
              } @else {
                <span class="avatar grp">{{ initials(c.name) }}</span>
              }
              <span class="mid">
                <span class="line1">
                  <span class="cname">{{ c.kind === 'direct' ? 'OCTO' : c.name }}</span>
                  @if (c.last) {
                    <span class="time">{{ time(c.last.createdAt) }}</span>
                  }
                </span>
                <span class="line2">
                  @if (store.typingBy()[c.key]) {
                    <span class="typing">OCTO is typing…</span>
                  } @else {
                    <span class="preview">{{ preview(c) }}</span>
                  }
                  @if (store.unread()[c.key]) {
                    <span class="badge">{{ store.unread()[c.key] }}</span>
                  }
                </span>
              </span>
            </button>
          }
          @if (store.me()?.role === 'OWNER' || store.me()?.role === 'SUPERVISOR') {
            <div class="tip">
              Tip: make a site group with your engineers — OCTO records every kharcha posted there, and answers when you write <b>&#64;octo</b>.
            </div>
          }
        </div>
        @if (store.me()?.role === 'OWNER' || store.me()?.role === 'SUPERVISOR') {
          <button class="fab" (click)="openNewGroup()" title="New group">＋ New group</button>
        }
      } @else {
        <!-- ───────── Thread ───────── -->
        <header>
          <button class="back" (click)="store.open(null)" title="Chats">←</button>
          @if (store.isGroup()) {
            <span class="avatar grp sm" (click)="info.set(true)">{{ initials(store.activeChat()?.name ?? '') }}</span>
          } @else {
            <img class="avatar sm" src="/favicon.svg" alt="OCTO" />
          }
          <div class="who" (click)="store.isGroup() && info.set(true)" [class.clickable]="store.isGroup()">
            @if (store.activeChat(); as c) {
              <div class="name">
                @if (c.kind === 'direct') {
                  OCTO <span class="verified" title="Business account">✔</span>
                } @else {
                  {{ c.name }}
                }
              </div>
              <div class="sub">
                @if (store.typing()) {
                  <span class="typing">OCTO is typing…</span>
                } @else if (c.kind === 'group') {
                  {{ memberLine(c) }}
                } @else {
                  {{ store.connected() ? 'online' : 'connecting…' }}
                }
              </div>
            }
          </div>
        </header>

        <div class="scroll" #scroller>
          <div class="enc">
            @if (store.isGroup()) {
              🔒 OCTO is in this group. Entries posted here go to the site ledger; ask with &#64;octo.
            } @else {
              🔒 Messages to OCTO are recorded in your site ledger.
            }
          </div>
          @if (!store.messages().length && !store.isGroup()) {
            <div class="hello">Say <b>Hi</b> to get started 👋</div>
          }
          @for (m of store.messages(); track m._id) {
            <octo-bubble [msg]="m" [token]="store.token" [sender]="senderOf(m)" [theirs]="theirs(m)" (tap)="tap($event)" (openList)="sheet.set($event)" />
          }
          @if (store.typing()) {
            <div class="dots"><span></span><span></span><span></span></div>
          }
        </div>

        <octo-composer [role]="store.me()?.role ?? 'UNKNOWN'" />
      }

      <!-- List picker -->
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
                <button class="opt" (click)="pick(r)">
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

      <!-- New group -->
      @if (newGroup()) {
        <div class="backdrop" (click)="newGroup.set(false)">
          <form class="sheet form" (click)="$event.stopPropagation()" (ngSubmit)="create()">
            <div class="sheet-head">
              <button type="button" (click)="newGroup.set(false)">✕</button>
              <b>New group</b>
            </div>
            <label>Group name <input name="gname" [(ngModel)]="gName" placeholder="e.g. Jhatikara Site Team" required /></label>
            <label>
              Site (entries in this group go to it)
              <select name="gsite" [(ngModel)]="gSite">
                <option [ngValue]="null">— No fixed site —</option>
                @for (s of store.sites(); track s.id) {
                  <option [ngValue]="s.id">{{ s.name }}</option>
                }
              </select>
            </label>
            <label>
              Members' phone numbers (one per line or comma separated)
              <textarea name="gmembers" [(ngModel)]="gMembers" rows="3" placeholder="9999000002&#10;9999000003"></textarea>
            </label>
            <p class="note">You and OCTO are added automatically. On real WhatsApp, members join by invite link (max 8 people).</p>
            @if (formError()) {
              <div class="err">{{ formError() }}</div>
            }
            <button class="primary" type="submit" [disabled]="busy()">Create group</button>
          </form>
        </div>
      }

      <!-- Group info -->
      @if (info() && store.activeChat(); as c) {
        <div class="backdrop" (click)="info.set(false)">
          <div class="sheet form" (click)="$event.stopPropagation()">
            <div class="sheet-head">
              <button (click)="info.set(false)">✕</button>
              <b>{{ c.name }}</b>
            </div>
            @if (c.site) {
              <div class="note">
                📍 Site: <b>{{ c.site }}</b>
              </div>
            }
            <div class="sec">{{ (c.members?.length ?? 0) + 1 }} participants</div>
            <div class="member">
              <img class="avatar xs" src="/favicon.svg" alt="" /><span><b>OCTO</b><small>Business · bot</small></span>
            </div>
            @for (p of c.members ?? []; track p.phone) {
              <div class="member">
                <span class="avatar xs" [attr.data-role]="p.role">{{ initials(p.name) }}</span>
                <span
                  ><b>{{ p.phone === store.me()?.phone ? 'You' : p.name }}</b
                  ><small>+{{ p.phone }} · {{ roleLabel[p.role] }}</small></span
                >
              </div>
            }
            <div class="add">
              <input [(ngModel)]="addPhone" placeholder="Add member: 10-digit phone" />
              <button (click)="add(c)" [disabled]="busy()">Add</button>
            </div>
            @if (formError()) {
              <div class="err">{{ formError() }}</div>
            }
            <button class="danger" (click)="leave(c)">Exit group</button>
          </div>
        </div>
      }
    </div>
  `,
  styles: `
    :host {
      display: flex;
      justify-content: center;
      align-items: center;
      height: 100vh;
      padding: 18px;
    }
    @media (max-width: 560px) {
      :host {
        padding: 0;
      }
      .phone {
        border-radius: 0 !important;
        border: 0 !important;
      }
    }

    /* The phone: one big glass slab */
    .phone {
      width: 100%;
      max-width: 480px;
      height: 100%;
      max-height: 940px;
      display: flex;
      flex-direction: column;
      position: relative;
      overflow: hidden;
      border-radius: 30px;
      background: rgba(10, 14, 26, 0.45);
      border: 1px solid var(--o-glass-border);
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.08),
        0 40px 90px -30px rgba(0, 0, 0, 0.85),
        0 0 0 8px rgba(255, 255, 255, 0.025);
      -webkit-backdrop-filter: blur(30px) saturate(150%);
      backdrop-filter: blur(30px) saturate(150%);
    }

    header {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 14px 14px 12px;
      position: relative;
      min-height: 64px;
      z-index: 5;
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.07), rgba(255, 255, 255, 0.02));
      border-bottom: 1px solid var(--line);
    }
    .back,
    .menu-btn {
      border: 0;
      background: transparent;
      color: var(--ink);
      width: 38px;
      height: 38px;
      border-radius: 12px;
      cursor: pointer;
      flex: none;
      display: grid;
      place-items: center;
      font-size: 20px;
      transition: background 0.15s;
    }
    .menu-btn {
      font-size: 22px;
    }
    .back:hover,
    .menu-btn:hover {
      background: var(--hover);
    }
    .avatar {
      width: 48px;
      height: 48px;
      border-radius: 16px;
      flex: none;
    }
    img.avatar {
      box-shadow: 0 8px 20px -8px rgba(45, 212, 191, 0.8);
    }
    .avatar.sm {
      width: 40px;
      height: 40px;
      border-radius: 13px;
    }
    .avatar.xs {
      width: 34px;
      height: 34px;
      border-radius: 11px;
      font-size: 12px;
    }
    span.avatar {
      display: grid;
      place-items: center;
      color: #fff;
      font-weight: 700;
      background: linear-gradient(135deg, #64748b, #475569);
      box-shadow: 0 6px 16px -8px rgba(0, 0, 0, 0.6);
    }
    .avatar.grp {
      background: linear-gradient(135deg, #2dd4bf, #6366f1);
      cursor: pointer;
    }
    span.avatar[data-role='OWNER'] {
      background: linear-gradient(135deg, #14b8a6, #0f766e);
    }
    span.avatar[data-role='SUPERVISOR'] {
      background: linear-gradient(135deg, #60a5fa, #4f46e5);
    }
    span.avatar[data-role='DEALER'] {
      background: linear-gradient(135deg, #fbbf24, #d97706);
    }
    .who {
      flex: 1;
      min-width: 0;
    }
    .who.clickable {
      cursor: pointer;
    }
    .name {
      font-weight: 650;
      font-size: 16px;
      letter-spacing: -0.015em;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    header > .who > .name:only-child,
    .list-title {
      font-size: 22px;
    }
    .verified {
      display: inline-grid;
      place-items: center;
      width: 16px;
      height: 16px;
      border-radius: 50%;
      background: linear-gradient(135deg, #2dd4bf, #34d399);
      color: #042f2b;
      font-size: 9px;
      font-weight: 800;
      vertical-align: middle;
      margin-left: 2px;
    }
    .sub {
      font-size: 12.5px;
      color: var(--muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .typing {
      color: #5eead4;
    }

    .menu {
      position: absolute;
      top: 60px;
      right: 12px;
      min-width: 250px;
      z-index: 30;
      overflow: hidden;
      border-radius: 16px;
      background: var(--o-glass-strong);
      border: 1px solid var(--o-glass-border);
      box-shadow:
        var(--o-glass-highlight),
        0 24px 50px -16px rgba(0, 0, 0, 0.8);
      -webkit-backdrop-filter: var(--o-blur);
      backdrop-filter: var(--o-blur);
      animation: pop 0.18s ease-out;
    }
    .me {
      padding: 14px 16px;
      display: grid;
      gap: 3px;
      border-bottom: 1px solid var(--line);
      font-size: 13px;
    }
    .me span {
      color: var(--muted);
    }
    .menu button {
      width: 100%;
      text-align: left;
      border: 0;
      background: transparent;
      padding: 12px 16px;
      font: inherit;
      cursor: pointer;
      color: #fda4af;
    }
    .menu button:hover {
      background: var(--hover);
    }

    /* Chat list */
    .list {
      flex: 1;
      overflow-y: auto;
      padding: 8px;
      display: grid;
      align-content: start;
      gap: 4px;
    }
    .row {
      width: 100%;
      display: flex;
      gap: 13px;
      align-items: center;
      padding: 11px 12px;
      border: 1px solid transparent;
      border-radius: 18px;
      background: transparent;
      cursor: pointer;
      text-align: left;
      font: inherit;
      color: var(--ink);
      transition:
        background 0.15s,
        border-color 0.15s;
    }
    .row:hover {
      background: var(--o-glass);
      border-color: var(--o-glass-border);
    }
    .mid {
      flex: 1;
      min-width: 0;
      display: grid;
      gap: 4px;
    }
    .line1,
    .line2 {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .cname {
      flex: 1;
      font-weight: 620;
      font-size: 15px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .time {
      font-size: 11.5px;
      color: var(--muted);
    }
    .preview {
      flex: 1;
      font-size: 13.5px;
      color: var(--muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .badge {
      color: #042f2b;
      font-size: 11px;
      font-weight: 800;
      min-width: 21px;
      height: 21px;
      border-radius: 11px;
      display: grid;
      place-items: center;
      padding: 0 6px;
      background: linear-gradient(135deg, #2dd4bf, #34d399);
      box-shadow: 0 4px 12px -4px rgba(45, 212, 191, 0.8);
    }
    .tip {
      margin: 12px 6px;
      padding: 12px 14px;
      font-size: 12.5px;
      color: var(--muted);
      line-height: 1.5;
      border-radius: 16px;
      background: rgba(45, 212, 191, 0.07);
      border: 1px solid rgba(45, 212, 191, 0.15);
    }
    .tip b {
      color: #5eead4;
    }
    .fab {
      position: absolute;
      right: 18px;
      bottom: 22px;
      border: 0;
      color: #042f2b;
      font: inherit;
      font-weight: 700;
      padding: 13px 20px;
      border-radius: 18px;
      cursor: pointer;
      background: linear-gradient(135deg, #2dd4bf, #34d399);
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.35),
        var(--o-glow);
      transition:
        transform 0.15s,
        filter 0.15s;
    }
    .fab:hover {
      transform: translateY(-2px);
      filter: brightness(1.06);
    }

    /* Thread */
    .scroll {
      flex: 1;
      overflow-y: auto;
      padding: 14px 12px;
      display: flex;
      flex-direction: column;
      background-image: radial-gradient(rgba(255, 255, 255, 0.028) 1px, transparent 1px);
      background-size: 20px 20px;
    }
    .enc {
      align-self: center;
      color: #fcd34d;
      background: rgba(251, 191, 36, 0.09);
      border: 1px solid rgba(251, 191, 36, 0.16);
      font-size: 12px;
      padding: 6px 14px;
      border-radius: 12px;
      margin-bottom: 12px;
      text-align: center;
      max-width: 90%;
    }
    .hello {
      align-self: center;
      margin-top: 30%;
      color: var(--muted);
      padding: 10px 16px;
      border-radius: 14px;
      background: var(--o-glass);
      border: 1px solid var(--o-glass-border);
    }
    .hello b {
      color: var(--ink);
    }
    .dots {
      align-self: flex-start;
      background: var(--bubble-out);
      border: 1px solid var(--line);
      border-radius: 14px;
      padding: 11px 13px;
      display: flex;
      gap: 4px;
    }
    .dots span {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #5eead4;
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
        opacity: 0.4;
      }
      30% {
        transform: translateY(-4px);
        opacity: 1;
      }
    }
    @keyframes pop {
      from {
        opacity: 0;
        transform: translateY(-4px) scale(0.98);
      }
    }
    @keyframes rise {
      from {
        transform: translateY(24px);
        opacity: 0;
      }
    }

    /* Bottom sheets */
    .backdrop {
      position: absolute;
      inset: 0;
      background: rgba(2, 4, 10, 0.5);
      -webkit-backdrop-filter: blur(4px);
      backdrop-filter: blur(4px);
      display: flex;
      align-items: flex-end;
      z-index: 20;
    }
    .sheet {
      width: 100%;
      border-radius: 26px 26px 0 0;
      padding-bottom: 14px;
      max-height: 82%;
      overflow-y: auto;
      color: var(--ink);
      background: var(--o-glass-strong);
      border-top: 1px solid var(--o-glass-border);
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.08),
        0 -20px 50px -20px rgba(0, 0, 0, 0.8);
      -webkit-backdrop-filter: var(--o-blur);
      backdrop-filter: var(--o-blur);
      animation: rise 0.22s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .sheet::before {
      content: '';
      display: block;
      width: 40px;
      height: 4px;
      border-radius: 2px;
      background: rgba(255, 255, 255, 0.2);
      margin: 8px auto 0;
    }
    .sheet-head {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 18px 14px;
      border-bottom: 1px solid var(--line);
      font-size: 15.5px;
    }
    .sheet-head button {
      border: 0;
      background: var(--hover);
      color: var(--ink);
      width: 30px;
      height: 30px;
      border-radius: 10px;
      font-size: 13px;
      cursor: pointer;
    }
    .sec {
      padding: 14px 18px 6px;
      color: #5eead4;
      font-size: 11.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
    }
    .opt {
      display: grid;
      width: calc(100% - 16px);
      margin: 2px 8px;
      text-align: left;
      padding: 12px 12px;
      border: 0;
      border-radius: 12px;
      background: transparent;
      color: var(--ink);
      font: inherit;
      cursor: pointer;
    }
    .opt:hover {
      background: var(--hover);
    }
    .opt small {
      color: var(--muted);
    }
    .form {
      display: grid;
      gap: 12px;
      padding-bottom: 22px;
    }
    .form label {
      display: grid;
      gap: 6px;
      padding: 0 18px;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--muted);
    }
    .form input,
    .form select,
    .form textarea {
      font: inherit;
      font-size: 14px;
      font-weight: 400;
      padding: 11px 13px;
      border-radius: 12px;
      color: var(--ink);
      background: rgba(255, 255, 255, 0.045);
      border: 1px solid var(--o-glass-border);
      box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.3);
      outline: none;
      transition:
        border-color 0.15s,
        box-shadow 0.15s;
    }
    .form input:focus,
    .form select:focus,
    .form textarea:focus {
      border-color: #2dd4bf;
      box-shadow: 0 0 0 4px rgba(45, 212, 191, 0.15);
    }
    .form select option {
      background: #111827;
    }
    .note {
      margin: 0 18px;
      font-size: 12.5px;
      color: var(--muted);
      line-height: 1.45;
    }
    .note b {
      color: var(--ink);
    }
    .err {
      margin: 0 18px;
      color: #fda4af;
      font-size: 13px;
    }
    .primary {
      margin: 6px 18px 0;
      padding: 13px;
      border: 0;
      border-radius: 16px;
      color: #042f2b;
      font: inherit;
      font-weight: 700;
      cursor: pointer;
      background: linear-gradient(135deg, #2dd4bf, #34d399);
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.35),
        var(--o-glow);
    }
    .primary:disabled {
      opacity: 0.5;
    }
    .member {
      display: flex;
      gap: 12px;
      align-items: center;
      padding: 7px 18px;
    }
    .member span:last-child {
      display: grid;
    }
    .member small {
      color: var(--muted);
      font-size: 12px;
    }
    .add {
      display: flex;
      gap: 8px;
      padding: 8px 18px;
    }
    .add input {
      flex: 1;
    }
    .add button {
      border: 0;
      border-radius: 12px;
      color: #042f2b;
      font-weight: 700;
      padding: 0 16px;
      font: inherit;
      cursor: pointer;
      background: linear-gradient(135deg, #2dd4bf, #34d399);
    }
    .danger {
      margin: 8px 18px 0;
      padding: 11px;
      border: 1px solid rgba(251, 113, 133, 0.3);
      border-radius: 16px;
      background: rgba(251, 113, 133, 0.08);
      color: #fda4af;
      font: inherit;
      font-weight: 600;
      cursor: pointer;
    }
    .danger:hover {
      background: rgba(251, 113, 133, 0.14);
    }
  `,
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

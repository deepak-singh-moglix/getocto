import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ChatMessage, Person, ROLE_LABEL } from './models';
import { Store } from './store';
import { initials, timeLabel } from './wa-format';

@Component({
  selector: 'octo-sidebar',
  imports: [FormsModule],
  template: `
    <header class="top">
      <div>
        <div class="title">Conversations</div>
        <div class="sub">{{ store.people().length }} people · read-only monitor</div>
      </div>
    </header>

    <div class="search"><input [ngModel]="query()" (ngModelChange)="query.set($event)" placeholder="Search name, phone or company" /></div>

    <div class="list">
      @for (group of groups(); track group.company) {
        <div class="group">{{ group.company || 'Not registered' }}</div>
        @for (p of group.people; track p.phone) {
          <button class="row" [class.active]="p.phone === store.activePhone()" (click)="store.select(p.phone)">
            <span class="avatar" [attr.data-role]="p.role">{{ initials(p.name) }}</span>
            <span class="mid">
              <span class="line1">
                <span class="name">{{ p.name }}</span>
                @if (last(p.phone); as m) {
                  <span class="time">{{ time(m.createdAt) }}</span>
                }
              </span>
              <span class="line2">
                <span class="role" [attr.data-role]="p.role">{{ roleLabel[p.role] }}</span>
                <span class="preview">{{ preview(p) }}</span>
                @if (store.typing()[p.phone]) {
                  <span class="typing">typing…</span>
                } @else if (store.unread()[p.phone]) {
                  <span class="badge">{{ store.unread()[p.phone] }}</span>
                }
              </span>
            </span>
            @if (p.role !== 'GROUP') {
              <span
                class="win"
                [class.open]="store.windowOpen(p.phone)"
                [title]="store.windowOpen(p.phone) ? '24h window open: free-form messages allowed' : '24h window closed: only templates'"
              ></span>
            }
          </button>
        }
      } @empty {
        <div class="empty">No one yet. Load the demo company in <b>Operations</b>, or log in with a new phone number at <b>/login</b> to onboard an owner.</div>
      }
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      background: var(--panel);
      border-right: 1px solid var(--line);
      min-width: 0;
    }
    .top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 16px;
      background: var(--panel-2);
      border-bottom: 1px solid var(--line);
    }
    .brand {
      display: flex;
      gap: 10px;
      align-items: center;
    }
    .logo {
      width: 36px;
      height: 36px;
      display: block;
    }
    .title {
      font-weight: 650;
      font-size: 15px;
    }
    .sub {
      font-size: 12px;
      color: var(--muted);
    }
    .icon {
      border: 0;
      background: transparent;
      font-size: 22px;
      cursor: pointer;
      color: var(--muted);
      width: 36px;
      height: 36px;
      border-radius: 50%;
    }
    .icon:hover {
      background: var(--hover);
    }
    .add {
      padding: 12px 16px;
      display: grid;
      gap: 8px;
      border-bottom: 1px solid var(--line);
      background: var(--panel-2);
    }
    .add input {
      padding: 8px 10px;
      border: 1px solid var(--line);
      border-radius: 8px;
      font: inherit;
    }
    .add button {
      padding: 8px;
      border: 0;
      border-radius: 8px;
      background: var(--brand);
      color: #fff;
      font-weight: 600;
      cursor: pointer;
    }
    .hint {
      margin: 0;
      font-size: 12px;
      color: var(--muted);
    }
    .err {
      color: #b91c1c;
      font-size: 12px;
    }
    .search {
      padding: 8px 12px;
    }
    .search input {
      width: 100%;
      box-sizing: border-box;
      padding: 8px 12px;
      border-radius: 8px;
      border: 0;
      background: var(--panel-2);
      color: var(--ink);
      font: inherit;
    }
    .list {
      overflow-y: auto;
      flex: 1;
    }
    .group {
      padding: 10px 16px 4px;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.6px;
      color: var(--brand);
      font-weight: 700;
    }
    .row {
      color: var(--ink);
      width: 100%;
      display: flex;
      gap: 12px;
      align-items: center;
      padding: 10px 14px;
      border: 0;
      background: transparent;
      cursor: pointer;
      text-align: left;
      font: inherit;
      border-bottom: 1px solid var(--line-soft);
    }
    .row:hover {
      background: var(--hover);
    }
    .row.active {
      background: var(--selected);
    }
    .avatar {
      flex: none;
      width: 42px;
      height: 42px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      color: #fff;
      font-weight: 700;
      font-size: 14px;
      background: #94a3b8;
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
    .mid {
      flex: 1;
      min-width: 0;
      display: grid;
      gap: 3px;
    }
    .line1,
    .line2 {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .name {
      font-weight: 600;
      flex: 1;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .time {
      font-size: 11px;
      color: var(--muted);
    }
    .role {
      font-size: 10px;
      padding: 1px 6px;
      border-radius: 6px;
      background: #e2e8f0;
      color: #334155;
      white-space: nowrap;
    }
    .role[data-role='OWNER'] {
      background: #ccfbf1;
      color: #115e59;
    }
    .role[data-role='SUPERVISOR'] {
      background: #dbeafe;
      color: #1e40af;
    }
    .role[data-role='DEALER'] {
      background: #fef3c7;
      color: #92400e;
    }
    .role[data-role='GROUP'] {
      background: #ccfbf1;
      color: #0f766e;
    }
    .preview {
      font-size: 13px;
      color: var(--muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      flex: 1;
    }
    .typing {
      font-size: 12px;
      color: var(--brand);
      font-style: italic;
    }
    .badge {
      background: var(--accent);
      color: #fff;
      font-size: 11px;
      font-weight: 700;
      min-width: 20px;
      height: 20px;
      border-radius: 10px;
      display: grid;
      place-items: center;
      padding: 0 5px;
    }
    .win {
      flex: none;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #cbd5e1;
    }
    .win.open {
      background: #22c55e;
    }
    .empty {
      padding: 24px;
      color: var(--muted);
      font-size: 14px;
      line-height: 1.5;
    }
  `,
})
export class Sidebar {
  readonly store = inject(Store);
  readonly roleLabel = ROLE_LABEL;
  readonly initials = initials;
  readonly time = timeLabel;
  readonly query = signal('');

  readonly groups = computed(() => {
    const q = this.query().toLowerCase();
    const map = new Map<string, Person[]>();
    for (const p of this.store.people()) {
      if (q && !`${p.name} ${p.phone} ${p.company}`.toLowerCase().includes(q)) continue;
      const list = map.get(p.company) ?? [];
      list.push(p);
      map.set(p.company, list);
    }
    return [...map.entries()].map(([company, people]) => ({ company, people }));
  });

  last(phone: string): ChatMessage | undefined {
    const list = this.store.messages()[phone];
    return list?.[list.length - 1];
  }

  preview(p: Person): string {
    const m = this.last(p.phone);
    if (!m) return p.sites.length ? p.sites.join(', ') : `+${p.phone}`;
    const prefix = p.role === 'GROUP' ? (m.direction === 'out' ? 'OCTO: ' : `${m.meta?.senderName ?? ''}: `) : m.direction === 'in' ? 'You: ' : '';
    const body = m.text || (m.type === 'audio' ? '🎤 Voice note' : m.type === 'image' ? '📷 Photo' : m.type === 'document' ? '📄 Document' : m.type);
    return prefix + body.replace(/\*/g, '').split('\n')[0];
  }
}

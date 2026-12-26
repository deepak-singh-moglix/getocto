import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { BillingPaymentRow, InvoiceShareRow } from '@octo/shared';
import { firstValueFrom } from 'rxjs';
import { adminCtx } from '../auth';
import { dateTime } from './ui.service';

/** "2 min ago", "3 h ago", "4 days ago". */
function ago(iso: string | null): string {
  if (!iso) return '';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 24 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} day${Math.round(m / 1440) === 1 ? '' : 's'} ago`;
}

/**
 * One invoice: open the PDF, send it to a person on WhatsApp (each gets their own link),
 * and who it went to with how many times each opened it. Used by the owner portal and the
 * admin console; `pdfUrl` and `shareUrl` are full /api paths for the side it is on.
 */
@Component({
  selector: 'octo-invoice-share',
  imports: [FormsModule],
  template: `
    <div class="inv">
      <div class="top">
        <div class="who">
          <b>{{ payment().invoiceNumber || 'Invoice' }}</b>
          <span class="muted">{{ sent().length ? sent().length + ' sent · ' + openedCount() + ' opened' : 'Not shared yet' }}</span>
        </div>
        <div class="btns">
          <a class="ib" [href]="pdfUrl()" target="_blank" rel="noopener">📄 View</a>
          <a class="ib" [href]="downloadUrl()" download>⬇ Download</a>
          <button class="ib pri" type="button" (click)="open.set(!open())" [attr.aria-expanded]="open()">↗ Share</button>
        </div>
      </div>
      @if (open()) {
        <form class="form" (submit)="share(); $event.preventDefault()">
          <input [(ngModel)]="name" name="name" placeholder="Name (e.g. Gupta CA)" aria-label="Name" maxlength="60" autocomplete="off" />
          <input [(ngModel)]="phone" name="phone" placeholder="WhatsApp number" aria-label="WhatsApp number" inputmode="tel" autocomplete="off" />
          <button class="ib pri" type="submit" [disabled]="busy() || !name.trim() || !phone.trim()">{{ busy() ? 'Sending…' : 'Send on WhatsApp' }}</button>
        </form>
        <p class="hint">They get their own link, so you can see when they open it.</p>
      }
      @if (error()) {
        <p class="err">{{ error() }}</p>
      }
      @if (sent().length) {
        <ul class="list">
          @for (s of sent(); track s.id) {
            <li>
              <div class="who">
                <b>{{ s.name }}</b>
                <span class="muted">+{{ s.phone }} · sent {{ dateTime(s.sharedAt) }}</span>
              </div>
              @if (s.opens) {
                <span class="tag ok" [title]="'First opened ' + dateTime(s.firstOpenedAt)">
                  Opened {{ s.opens === 1 ? 'once' : s.opens + ' times' }} · {{ ago(s.lastOpenedAt) }}
                </span>
              } @else {
                <span class="tag">Not opened yet</span>
              }
            </li>
          }
        </ul>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      --line: var(--p-line, var(--o-border, #e5e7eb));
      --brand: var(--p-brand, var(--o-primary, #0f766e));
    }
    .inv {
      border: 1px solid var(--line);
      border-radius: 12px;
      padding: 12px;
      min-width: 0;
    }
    .top,
    .list li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .who {
      display: flex;
      flex-direction: column;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .muted {
      color: #6b7280;
      font-size: 12px;
    }
    .btns {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .ib {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 36px;
      padding: 0 12px;
      border: 1px solid var(--line);
      border-radius: 10px;
      background: #fff;
      color: inherit;
      font: inherit;
      font-size: 13px;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
    }
    .ib.pri {
      background: var(--brand);
      border-color: var(--brand);
      color: #fff;
    }
    .ib:disabled {
      opacity: 0.6;
      cursor: default;
    }
    .form {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 10px;
    }
    .form input {
      flex: 1 1 150px;
      min-width: 0;
      height: 38px;
      padding: 0 10px;
      border: 1px solid var(--line);
      border-radius: 10px;
      font: inherit;
    }
    .hint {
      margin: 6px 0 0;
      color: #6b7280;
      font-size: 12px;
    }
    .err {
      margin: 6px 0 0;
      color: #b91c1c;
      font-size: 13px;
    }
    .list {
      list-style: none;
      padding: 0;
      margin: 10px 0 0;
    }
    .list li {
      padding: 8px 0;
      border-top: 1px solid var(--line);
    }
    .tag {
      padding: 3px 9px;
      border-radius: 999px;
      background: #f1f5f9;
      color: #475569;
      font-size: 12px;
      font-weight: 600;
    }
    .tag.ok {
      background: #ecfdf5;
      color: #047857;
    }
  `,
})
export class InvoiceShare {
  readonly payment = input.required<BillingPaymentRow>();
  readonly pdfUrl = input.required<string>();
  readonly shareUrl = input.required<string>();
  /** Admin console (admin token) rather than the owner portal. */
  readonly admin = input(false);
  private readonly http = inject(HttpClient);
  private readonly added = signal<InvoiceShareRow[]>([]);
  readonly sent = computed(() => [...this.added(), ...this.payment().shares]);
  /** The same PDF, saved as a file instead of opened. */
  readonly downloadUrl = computed(() => this.pdfUrl() + (this.pdfUrl().includes('?') ? '&' : '?') + 'download=1');
  readonly openedCount = computed(() => this.sent().filter((s) => s.opens > 0).length);
  readonly open = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly dateTime = dateTime;
  readonly ago = ago;
  name = '';
  phone = '';

  async share() {
    this.busy.set(true);
    this.error.set('');
    try {
      const body = { name: this.name.trim(), phone: this.phone.trim() };
      const opts = this.admin() ? adminCtx() : {};
      const row = await firstValueFrom(this.http.post<InvoiceShareRow>(this.shareUrl(), body, opts));
      this.added.update((a) => [row, ...a]);
      this.name = this.phone = '';
      this.open.set(false);
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'Could not send it. Try again.');
    } finally {
      this.busy.set(false);
    }
  }
}

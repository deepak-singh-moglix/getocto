import { Component, inject, OnInit, signal } from '@angular/core';
import type { InvoiceShareRow } from '@octo/shared';
import { dateTime } from '../../ui/ui.service';
import { Portal } from './portal';

/** PDFs the owner sent from WhatsApp or the billing page: to whom, and whether they opened them. */
@Component({
  selector: 'pt-shared-pdfs',
  template: `
    <section class="card mt">
      <h2>📤 Shared PDFs</h2>
      <p class="small muted">
        Tap <b>📤 Share PDF</b> under the summary on WhatsApp to send it to someone. Each person gets their own link, so you see who opened it.
      </p>
      @if (rows(); as rows) {
        <ul class="sh">
          @for (s of rows; track s.id) {
            <li>
              <div class="who">
                <b>{{ s.name }}</b>
                <span class="small muted">+{{ s.phone }} · {{ s.title }} · sent {{ dateTime(s.sharedAt) }}</span>
              </div>
              @if (s.opens) {
                <span class="tag ok" [title]="'First opened ' + dateTime(s.firstOpenedAt)">
                  Opened {{ s.opens === 1 ? 'once' : s.opens + ' times' }} · last {{ dateTime(s.lastOpenedAt) }}
                </span>
              } @else {
                <span class="tag">Not opened yet</span>
              }
            </li>
          } @empty {
            <li class="empty">Nothing shared yet.</li>
          }
        </ul>
      } @else {
        <p class="small muted">Loading…</p>
      }
    </section>
  `,
  styles: `
    .mt {
      margin-top: 14px;
    }
    .sh {
      list-style: none;
      padding: 0;
      margin: 10px 0 0;
    }
    .sh li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 0;
      border-top: 1px solid var(--p-line);
    }
    .who {
      display: flex;
      flex-direction: column;
      min-width: 0;
      overflow-wrap: anywhere;
    }
  `,
})
export class SharedPdfs implements OnInit {
  private readonly p = inject(Portal);
  readonly rows = signal<InvoiceShareRow[] | null>(null);
  readonly dateTime = dateTime;

  async ngOnInit() {
    try {
      this.rows.set(await this.p.get<InvoiceShareRow[]>('/shares', false));
    } catch {
      this.rows.set([]);
    }
  }
}

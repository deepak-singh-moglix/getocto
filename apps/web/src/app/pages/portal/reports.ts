import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Portal } from './portal';
import { SharedPdfs } from './shared-pdfs';
import type { DealerAccount as Dealer, LabourGrid as Labour } from '@octo/shared';

/** Download any report for any dates and sites. */
@Component({
  selector: 'pt-reports',
  imports: [FormsModule, SharedPdfs],
  template: `
    <div class="head">
      <div>
        <h1>Reports</h1>
        <p>{{ p.rangeLabel() }} · change the dates at the top</p>
      </div>
      <div class="actions">
        <select [ngModel]="site()" (ngModelChange)="site.set($event)" aria-label="Site">
          <option value="">All sites</option>
          @for (s of p.me()?.sites ?? []; track s.id) {
            <option [value]="s.id">{{ s.name }}</option>
          }
        </select>
      </div>
    </div>
    <div class="grid g3">
      @for (r of reports; track r.type) {
        <section class="card rep">
          <h2>{{ r.icon }} {{ r.title }}</h2>
          <p>{{ r.text }}</p>
          <div class="actions">
            @if (r.pdf) {
              <a class="btn primary" [href]="p.reportUrl(r.type, 'pdf', site() || null)">⬇ PDF</a>
            }
            <a class="btn" [href]="p.reportUrl(r.type, 'csv', r.type === 'dealers' ? null : site() || null)">⬇ Excel (CSV)</a>
          </div>
        </section>
      }
    </div>
    <p class="small muted">CSV files open in Excel and Google Sheets. The PDF is ready to share on WhatsApp with partners or your accountant.</p>
    <pt-shared-pdfs />
  `,
})
export class PortalReports {
  readonly p = inject(Portal);
  readonly site = signal('');
  readonly reports = [
    {
      type: 'summary',
      icon: '📊',
      title: 'Site report',
      pdf: true,
      text: 'Spend by site and category, cash with engineers, deliveries, labour, progress and what needs attention.',
    },
    {
      type: 'ledger',
      icon: '💰',
      title: 'Ledger',
      pdf: false,
      text: 'Every cash and UPI entry with site, head, item, paid to, who entered it and who held the cash.',
    },
    {
      type: 'materials',
      icon: '📦',
      title: 'Deliveries',
      pdf: false,
      text: 'Every delivery with dealer, items, challan, bill amount, dealer confirmation and disputes.',
    },
    {
      type: 'labour',
      icon: '👷',
      title: 'Labour sheet',
      pdf: false,
      text: 'Daily haazri head count and names per site, plus subcontractor work and payment requests.',
    },
    { type: 'dealers', icon: '📒', title: 'Dealer balances', pdf: false, text: 'Billed, paid and due for every dealer (all dates).' },
  ];
}

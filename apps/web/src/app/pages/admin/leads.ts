import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { adminCtx } from '../../auth';
import { Icon } from '../../ui/icon';
import { dateTime } from '../../ui/ui.service';

type Status = 'NEW' | 'CONTACTED' | 'WON' | 'LOST';
interface Lead {
  _id: string;
  name: string;
  phone: string;
  company?: string | null;
  city?: string | null;
  sites?: string | null;
  role?: string | null;
  message?: string | null;
  utm?: Record<string, string>;
  status: Status;
  createdAt: string;
}

/** Demo requests from the website's contact page. */
@Component({
  selector: 'octo-leads',
  imports: [Icon],
  template: `
    <div class="o-page">
      <div class="o-page-head">
        <div>
          <h1>Leads</h1>
          <p>Demo requests from the website. New ones are also sent to the team on WhatsApp.</p>
        </div>
      </div>
      <section class="o-card">
        <div class="o-card-head">
          <octo-icon name="user" [size]="17" /><h3>Demo requests</h3>
          <div class="o-right">
            <div class="o-seg">
              @for (f of filters; track f.id) {
                <button [class.on]="status() === f.id" (click)="status.set(f.id)">{{ f.label }} @if (count(f.id)) {<span class="o-muted">· {{ count(f.id) }}</span>}</button>
              }
            </div>
            <button class="o-btn o-btn-ghost" (click)="load()" title="Refresh"><octo-icon name="refresh" [size]="15" /></button>
          </div>
        </div>
        @if (loaded()) {
          <div class="o-table-wrap">
            <table class="o-table">
              <thead><tr><th>Received</th><th>Name</th><th>Phone</th><th>Company · City</th><th>Sites · Role</th><th>Message</th><th>Status</th></tr></thead>
              <tbody>
                @for (l of filtered(); track l._id) {
                  <tr>
                    <td class="muted nowrap">{{ dt(l.createdAt) }}</td>
                    <td><b>{{ l.name }}</b></td>
                    <td class="nowrap"><a [href]="'https://wa.me/' + l.phone" target="_blank" rel="noopener">+{{ l.phone }}</a></td>
                    <td>{{ join(l.company, l.city) }}</td>
                    <td>{{ join(l.sites, l.role) }}</td>
                    <td class="msg">{{ l.message || '–' }}@if (utm(l)) {<span class="sub">{{ utm(l) }}</span>}</td>
                    <td>
                      <select class="o-select" [value]="l.status" (change)="setStatus(l, $any($event.target).value)" aria-label="Lead status">
                        @for (f of filters.slice(1); track f.id) {
                          <option [value]="f.id">{{ f.label }}</option>
                        }
                      </select>
                    </td>
                  </tr>
                } @empty {
                  <tr><td colspan="7"><div class="o-empty"><octo-icon name="user" [size]="26" /><b>No leads yet</b><p>Requests from the website’s “Book a demo” form show up here.</p></div></td></tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <div class="o-skel" style="height:240px;margin:16px"></div>
        }
      </section>
    </div>
  `,
  styles: `
    .msg { max-width: 320px; white-space: pre-line; }
    .sub { display: block; color: var(--o-text-2); font-size: 12px; margin-top: 2px; }
    .o-select { font: inherit; font-size: 13px; padding: 5px 8px; border-radius: 8px; border: 1px solid var(--o-border-strong); background: var(--o-surface); color: var(--o-text); }
    a { color: var(--o-accent, #0f766e); text-decoration: none; }
  `,
})
export class LeadsPage implements OnInit {
  private readonly http = inject(HttpClient);
  readonly leads = signal<Lead[]>([]);
  readonly loaded = signal(false);
  readonly status = signal<'' | Status>('');
  readonly filters: { id: '' | Status; label: string }[] = [
    { id: '', label: 'All' },
    { id: 'NEW', label: 'New' },
    { id: 'CONTACTED', label: 'Contacted' },
    { id: 'WON', label: 'Won' },
    { id: 'LOST', label: 'Lost' },
  ];
  readonly filtered = computed(() => (this.status() ? this.leads().filter((l) => l.status === this.status()) : this.leads()));
  readonly dt = dateTime;

  ngOnInit() {
    this.load();
  }

  async load() {
    this.leads.set(await firstValueFrom(this.http.get<Lead[]>('/api/admin/leads', adminCtx())));
    this.loaded.set(true);
  }

  count(id: '' | Status) {
    return id ? this.leads().filter((l) => l.status === id).length : 0;
  }

  join(...v: (string | null | undefined)[]) {
    return v.filter(Boolean).join(' · ') || '–';
  }

  utm(l: Lead) {
    return Object.values(l.utm ?? {}).join(' / ');
  }

  async setStatus(l: Lead, status: Status) {
    const updated = await firstValueFrom(this.http.patch<Lead>(`/api/admin/leads/${l._id}`, { status }, adminCtx()));
    this.leads.update((all) => all.map((x) => (x._id === l._id ? { ...x, status: updated.status } : x)));
  }
}

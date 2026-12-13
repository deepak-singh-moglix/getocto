import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, Injectable, input, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { adminCtx } from '../../auth';

/** OCTO team portal: shared API client, formatting and a tiny bar chart. */

export type LeadStatus = 'NEW' | 'CONTACTED' | 'DEMO' | 'WON' | 'LOST';
export const LEAD_STATUSES: LeadStatus[] = ['NEW', 'CONTACTED', 'DEMO', 'WON', 'LOST'];
export const LEAD_LABEL: Record<LeadStatus, string> = { NEW: 'New', CONTACTED: 'Contacted', DEMO: 'Demo done', WON: 'Won', LOST: 'Lost' };
export const LEAD_TONE: Record<LeadStatus, string> = { NEW: 'info', CONTACTED: 'primary', DEMO: 'warn', WON: 'success', LOST: '' };

export interface LeadActivity {
  at: string;
  kind: 'CREATED' | 'NOTE' | 'CALL' | 'STATUS' | 'FOLLOW_UP' | 'CONVERTED';
  text: string;
  by: string;
}
export interface Lead {
  _id: string;
  name: string;
  phone: string;
  company?: string | null;
  city?: string | null;
  sites?: string | null;
  role?: string | null;
  message?: string | null;
  source?: string | null;
  utm?: Record<string, string>;
  status: LeadStatus;
  followUpAt?: string | null;
  companyId?: string | null;
  activity: LeadActivity[];
  createdAt: string;
  updatedAt: string;
}
export interface CustomerRow {
  id: string;
  name: string;
  owner: { name: string; phone: string } | null;
  sites: number;
  supervisors: number;
  dealers: number;
  trades: number;
  lastActive: string | null;
  messages7d: number;
  spendMonth: number;
  spendAll: number;
  openAlerts: number;
  fromLead: boolean;
  createdAt: string;
}

@Injectable({ providedIn: 'root' })
export class AdminApi {
  private readonly http = inject(HttpClient);
  /** Follow-ups due + new leads, for the nav badge. */
  readonly leadBadge = signal(0);

  get<T>(url: string) {
    return firstValueFrom(this.http.get<T>(`/api/admin${url}`, adminCtx()));
  }
  post<T>(url: string, body: unknown) {
    return firstValueFrom(this.http.post<T>(`/api/admin${url}`, body, adminCtx()));
  }
  patch<T>(url: string, body: unknown) {
    return firstValueFrom(this.http.patch<T>(`/api/admin${url}`, body, adminCtx()));
  }

  async refreshBadge() {
    try {
      const s = await this.get<{ leads: { dueToday: number; byStatus: Record<string, number> } }>('/platform/stats');
      this.leadBadge.set(s.leads.dueToday + (s.leads.byStatus['NEW'] ?? 0));
    } catch {
      /* the badge is a nicety */
    }
  }
}

/** "5 min ago", "3 days ago", "–". */
export function ago(iso: string | Date | null | undefined): string {
  if (!iso) return 'Never';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  const d = Math.floor(s / 86400);
  if (d < 30) return `${d} day${d === 1 ? '' : 's'} ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function daysSince(iso: string | Date | null | undefined) {
  return iso ? (Date.now() - new Date(iso).getTime()) / 86_400_000 : Infinity;
}

export const shortDate = (iso: string | Date | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '–';

export const compactInr = (n: number | null | undefined) => {
  if (n == null) return '–';
  const a = Math.abs(n);
  if (a >= 1e7) return `₹${(n / 1e7).toFixed(a >= 1e8 ? 0 : 1)} Cr`;
  if (a >= 1e5) return `₹${(n / 1e5).toFixed(a >= 1e6 ? 0 : 1)} L`;
  return '₹' + Math.round(n).toLocaleString('en-IN');
};

/** Minimal vertical bar chart: one or more series over the same labels. */
@Component({
  selector: 'octo-bars',
  host: { '[class.sparse]': 'sparse()' },
  template: `
    <div class="bars" [style.height.px]="height()">
      @for (col of cols(); track $index) {
        <div class="col" [title]="col.title">
          <div class="stack">
            @for (b of col.bars; track $index) {
              <span [style.height.%]="b.pct" [style.background]="b.color"></span>
            }
          </div>
          <small>{{ col.label }}</small>
        </div>
      }
    </div>
    @if (series().length > 1) {
      <div class="legend">
        @for (s of series(); track s.name) {
          <span><i [style.background]="s.color"></i>{{ s.name }}</span>
        }
      </div>
    }
  `,
  styles: `
    :host { display: block; }
    .bars { display: flex; align-items: stretch; gap: 6px; }
    .col { flex: 1; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
    .stack { flex: 1; display: flex; align-items: flex-end; gap: 2px; border-bottom: 1px solid var(--o-border); }
    .stack span { flex: 1; min-height: 2px; border-radius: 4px 4px 0 0; transition: height .3s; opacity: .9; }
    small { font-size: 10.5px; color: var(--o-text-3); text-align: center; white-space: nowrap; overflow: hidden; min-height: 1.3em; }
    /* Few labels on many bars: a label may run over its neighbours' empty slots. */
    :host(.sparse) small { overflow: visible; display: flex; justify-content: center; }
    .legend { display: flex; gap: 14px; margin-top: 10px; font-size: 12px; color: var(--o-text-2); }
    .legend i { display: inline-block; width: 9px; height: 9px; border-radius: 3px; margin-right: 6px; }
  `,
})
export class Bars {
  readonly labels = input.required<string[]>();
  readonly series = input.required<{ name: string; color: string; values: number[] }[]>();
  readonly height = input(150);
  /** Most labels are blank, so the rest may spill over their neighbours. */
  readonly sparse = input(false);
  readonly cols = computed(() => {
    const max = Math.max(1, ...this.series().flatMap((s) => s.values));
    return this.labels().map((label, i) => ({
      label,
      title: `${label}: ${this.series()
        .map((s) => `${s.name} ${s.values[i] ?? 0}`)
        .join(', ')}`,
      bars: this.series().map((s) => ({ color: s.color, pct: ((s.values[i] ?? 0) / max) * 100 })),
    }));
  });
}

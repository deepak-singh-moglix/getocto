import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, Injectable, input, OnDestroy, OnInit, signal, ViewEncapsulation } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { Auth } from '../../auth';
import { PtBillingBanner } from './billing-banner';
import { Dashboard } from '../dashboard';
import { Icon } from '../../site/icons';
import type { PortalMe as Me } from '@octo/shared';
export type { PortalMe as Me } from '@octo/shared';

export type Preset = 'today' | 'yesterday' | 'week' | 'month' | 'last30' | 'lastMonth' | 'custom';
const PRESETS: { id: Preset; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'week', label: 'This week' },
  { id: 'month', label: 'This month' },
  { id: 'last30', label: 'Last 30 days' },
  { id: 'lastMonth', label: 'Last month' },
  { id: 'custom', label: 'Custom dates' },
];

const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

function presetRange(p: Preset): [string, string] {
  const t = new Date();
  switch (p) {
    case 'today':
      return [key(t), key(t)];
    case 'yesterday':
      return [key(addDays(t, -1)), key(addDays(t, -1))];
    case 'week':
      return [key(addDays(t, -((t.getDay() + 6) % 7))), key(t)];
    case 'last30':
      return [key(addDays(t, -29)), key(t)];
    case 'lastMonth':
      return [key(new Date(t.getFullYear(), t.getMonth() - 1, 1)), key(new Date(t.getFullYear(), t.getMonth(), 0))];
    default:
      return [key(new Date(t.getFullYear(), t.getMonth(), 1)), key(t)];
  }
}

@Injectable({ providedIn: 'root' })
export class Portal {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(Auth);
  readonly presets = PRESETS;
  readonly me = signal<Me | null>(null);
  readonly preset = signal<Preset>((sessionStorage.getItem('octo.portal.preset') as Preset) || 'month');
  readonly from = signal('');
  readonly to = signal('');
  readonly owner = computed(() => this.me()?.role === 'OWNER');
  readonly rangeLabel = computed(() => (this.from() === this.to() ? fmtDay(this.from()) : `${fmtDay(this.from(), false)} – ${fmtDay(this.to())}`));

  constructor() {
    const saved = sessionStorage.getItem('octo.portal.range');
    if (this.preset() === 'custom' && saved) {
      const [f, t] = saved.split('|');
      this.from.set(f!);
      this.to.set(t!);
    } else this.setPreset(this.preset());
  }

  setPreset(p: Preset) {
    this.preset.set(p);
    sessionStorage.setItem('octo.portal.preset', p);
    if (p === 'custom') return;
    const [f, t] = presetRange(p);
    this.from.set(f);
    this.to.set(t);
  }

  setCustom(f: string, t: string) {
    if (!f || !t) return;
    const [a, b] = f <= t ? [f, t] : [t, f];
    this.preset.set('custom');
    this.from.set(a);
    this.to.set(b);
    sessionStorage.setItem('octo.portal.preset', 'custom');
    sessionStorage.setItem('octo.portal.range', `${a}|${b}`);
  }

  async loadMe() {
    if (!this.me()) this.me.set(await this.get<Me>('/me', false));
    return this.me()!;
  }

  /** GET /api/dash/<path>, with the date range unless `ranged` is false. */
  get<T>(path: string, ranged = true, extra: Record<string, string> = {}) {
    const params = { ...(ranged ? { from: this.from(), to: this.to() } : {}), ...extra };
    return firstValueFrom(this.http.get<T>(`/api/dash${path}`, { params }));
  }

  /** POST /api/dash/<path> with a JSON body. */
  post<T>(path: string, body: unknown) {
    return firstValueFrom(this.http.post<T>(`/api/dash${path}`, body));
  }

  media(id: string | null | undefined) {
    return id ? `/api/media/${id}?token=${encodeURIComponent(this.auth.dashToken ?? '')}` : null;
  }

  reportUrl(type: string, format: 'csv' | 'pdf', site?: string | null) {
    const q = new URLSearchParams({ type, format, from: this.from(), to: this.to(), token: this.auth.dashToken ?? '' });
    if (site) q.set('site', site);
    return `/api/dash/report?${q}`;
  }

  logout() {
    this.auth.dashToken = null;
    this.me.set(null);
  }
}

export function fmtDay(k: string, year = true) {
  if (!k) return '';
  const d = new Date(`${k}T00:00:00`);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
}
export const inr = (n: number | null | undefined) => (n == null ? '–' : (n < 0 ? '−₹' : '₹') + Math.abs(Math.round(n)).toLocaleString('en-IN'));
export const lakh = (n: number | null | undefined) => {
  if (n == null) return '–';
  const a = Math.abs(n);
  const s = n < 0 ? '−' : '';
  if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(2)} L`;
  return inr(n);
};
export const when = (iso: string | Date) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })}`;
};
export const RECEIPT: Record<string, { label: string; tone: string }> = {
  VERIFIED: { label: 'Confirmed', tone: 'ok' },
  DISPUTED: { label: 'Disputed', tone: 'bad' },
  PENDING_DEALER: { label: 'Waiting for dealer', tone: 'warn' },
  AWAITING_DEALER_PHONE: { label: 'Dealer number needed', tone: 'warn' },
};
export const JOB: Record<string, { label: string; tone: string }> = {
  PENDING_VERIFY: { label: 'Waiting for site check', tone: 'warn' },
  VERIFIED: { label: 'Verified', tone: 'ok' },
  REJECTED: { label: 'Rejected', tone: 'bad' },
  PAID: { label: 'Paid', tone: 'ok' },
};
export const INDENT: Record<string, { label: string; tone: string }> = {
  PENDING_APPROVAL: { label: 'Needs your approval', tone: 'warn' },
  ORDERED: { label: 'Ordered', tone: '' },
  HOLD: { label: 'On hold', tone: 'warn' },
  DELIVERED: { label: 'Delivered', tone: 'ok' },
};

/** Spend per day as bars (hover for the amount). */
@Component({
  selector: 'pt-trend',
  template: `
    <div class="trend" [style.height.px]="height()">
      @for (b of bars(); track b.day) {
        <div class="tcol" [title]="b.title"><span [style.height.%]="b.pct" [class.zero]="!b.value"></span></div>
      }
    </div>
    <div class="taxis">
      <span>{{ first() }}</span><span>{{ last() }}</span>
    </div>
  `,
})
export class Trend {
  readonly data = input.required<{ day: string; total: number }[]>();
  readonly height = input(130);
  readonly bars = computed(() => {
    const max = Math.max(1, ...this.data().map((d) => d.total));
    return this.data().map((d) => ({ day: d.day, value: d.total, pct: (d.total / max) * 100, title: `${fmtDay(d.day)}: ${inr(d.total)}` }));
  });
  readonly first = computed(() => fmtDay(this.data()[0]?.day ?? '', false));
  readonly last = computed(() => fmtDay(this.data().at(-1)?.day ?? '', false));
}

/** Horizontal share bars: label, amount, percentage of the total. */
@Component({
  selector: 'pt-shares',
  template: `
    @for (r of rows(); track r.label) {
      <div class="share">
        <span class="sl">{{ r.label }}</span>
        <span class="sa">{{ inr(r.amount) }}</span>
        <div class="sb"><span [style.width.%]="r.pct"></span></div>
      </div>
    } @empty {
      <p class="muted">Nothing recorded for these dates.</p>
    }
  `,
})
export class Shares {
  readonly items = input.required<{ label: string; amount: number }[]>();
  readonly inr = inr;
  readonly rows = computed(() => {
    const total = this.items().reduce((a, b) => a + b.amount, 0) || 1;
    return this.items().map((i) => ({ ...i, pct: Math.round((i.amount / total) * 100) }));
  });
}

/** Date range picker used at the top of every page. */
@Component({
  selector: 'pt-range',
  imports: [FormsModule],
  template: `
    <div class="range">
      <select [ngModel]="p.preset()" (ngModelChange)="p.setPreset($event)" aria-label="Dates">
        @for (x of p.presets; track x.id) {
          <option [value]="x.id">{{ x.label }}</option>
        }
      </select>
      @if (p.preset() === 'custom') {
        <input type="date" [ngModel]="p.from()" (ngModelChange)="p.setCustom($event, p.to())" aria-label="From" />
        <input type="date" [ngModel]="p.to()" (ngModelChange)="p.setCustom(p.from(), $event)" aria-label="To" />
      } @else {
        <span class="rl">{{ p.rangeLabel() }}</span>
      }
    </div>
  `,
})
export class RangePicker {
  readonly p = inject(Portal);
}

/** Shell: owners get the full portal; supervisors keep the simple dashboard.
 *  Phones get an app layout: one-line top bar, bottom tabs, a "More" sheet, and tables as cards. */
@Component({
  selector: 'octo-portal',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, RangePicker, Dashboard, Icon, PtBillingBanner],
  encapsulation: ViewEncapsulation.None,
  styleUrl: './portal.scss',
  host: { '(document:keydown.escape)': 'more.set(false)' },
  template: `
    @if (p.me(); as me) {
      @if (me.role !== 'OWNER') {
        <octo-dashboard />
      } @else {
        <div class="pt">
          <header class="pt-top">
            <a routerLink="/dash" class="pt-brand"
              ><img src="/favicon.svg" alt="" width="30" height="30" /><span
                ><b>{{ me.company }}</b
                ><small class="wide">OCTO owner portal</small><small class="narrow">{{ p.rangeLabel() }}</small></span
              ></a
            >
            <pt-range />
            <button class="pt-out" (click)="logout()">Log out</button>
          </header>
          <nav class="pt-nav" aria-label="Sections">
            <a routerLink="/dash" routerLinkActive="on" [routerLinkActiveOptions]="{ exact: true }">Overview</a>
            @for (s of me.sites; track s.id) {
              <a [routerLink]="['/dash/site', s.id]" routerLinkActive="on" class="site-link">{{ s.name }}</a>
            }
            <span class="sep"></span>
            <a routerLink="/dash/money" routerLinkActive="on">Money</a>
            <a routerLink="/dash/materials" routerLinkActive="on">Material & dealers</a>
            <a routerLink="/dash/labour" routerLinkActive="on">Labour</a>
            <a routerLink="/dash/alerts" routerLinkActive="on">Alerts</a>
            <a routerLink="/dash/reports" routerLinkActive="on">Reports</a>
            <a routerLink="/dash/billing" routerLinkActive="on">Subscription</a>
          </nav>
          <main class="pt-main"><pt-billing-banner /><router-outlet /></main>

          <nav class="pt-tabs" aria-label="Main">
            <a routerLink="/dash" routerLinkActive="on" [routerLinkActiveOptions]="{ exact: true }"><octo-icon name="home" size="22px" /><span>Home</span></a>
            <a routerLink="/dash/money" routerLinkActive="on"><octo-icon name="wallet" size="22px" /><span>Money</span></a>
            <a routerLink="/dash/materials" routerLinkActive="on"><octo-icon name="package" size="22px" /><span>Material</span></a>
            <a routerLink="/dash/labour" routerLinkActive="on"><octo-icon name="helmet" size="22px" /><span>Labour</span></a>
            <button type="button" [class.on]="more() || inMore()" (click)="more.set(!more())" [attr.aria-expanded]="more()">
              <octo-icon name="grid" size="22px" /><span>More</span>
            </button>
          </nav>

          @if (more()) {
            <div class="pt-scrim" (click)="more.set(false)"></div>
            <div class="pt-sheet" role="dialog" aria-modal="true" aria-label="More">
              <span class="grab" aria-hidden="true"></span>
              @if (me.sites.length) {
                <p class="sh">Sites</p>
                @for (s of me.sites; track s.id) {
                  <a [routerLink]="['/dash/site', s.id]" routerLinkActive="on"
                    ><octo-icon name="site" size="20px" /><span>{{ s.name }}</span
                    ><octo-icon name="chevron" size="16px"
                  /></a>
                }
              }
              <p class="sh">More</p>
              <a routerLink="/dash/alerts" routerLinkActive="on"
                ><octo-icon name="alert" size="20px" /><span>Alerts</span><octo-icon name="chevron" size="16px"
              /></a>
              <a routerLink="/dash/reports" routerLinkActive="on"
                ><octo-icon name="file" size="20px" /><span>Reports</span><octo-icon name="chevron" size="16px"
              /></a>
              <a routerLink="/dash/billing" routerLinkActive="on"
                ><octo-icon name="rupee" size="20px" /><span>Subscription</span><octo-icon name="chevron" size="16px"
              /></a>
              <button type="button" class="out" (click)="logout()"><octo-icon name="logout" size="20px" /><span>Log out</span></button>
            </div>
          }
        </div>
      }
    } @else if (error()) {
      <div class="pt-center">
        <p>{{ error() }}</p>
        <button (click)="logout()">Log in again</button>
      </div>
    } @else {
      <div class="pt-center"><p>Loading…</p></div>
    }
  `,
})
export class PortalShell implements OnInit, OnDestroy {
  readonly p = inject(Portal);
  private readonly router = inject(Router);
  readonly error = signal('');
  /** The phone "More" sheet. */
  readonly more = signal(false);
  /** The current page lives under "More" (a site, alerts or reports), so that tab shows as current. */
  readonly inMore = signal(false);
  private labeller?: MutationObserver;
  private manifest?: { el: HTMLLinkElement; href: string };

  async ngOnInit() {
    this.useAppManifest();
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe((e) => {
      this.more.set(false);
      this.inMore.set(/^\/dash\/(site|alerts|reports|billing)/.test(e.urlAfterRedirects));
      window.scrollTo({ top: 0 });
    });
    this.inMore.set(/^\/dash\/(site|alerts|reports|billing)/.test(this.router.url));
    try {
      await this.p.loadMe();
    } catch {
      this.error.set('Could not open the portal. Your login may have expired.');
    }
    // On phones tables turn into cards; each cell shows its column name from data-label.
    this.labeller = new MutationObserver(() => labelCells(document.querySelector('.pt-main')));
    this.labeller.observe(document.body, { childList: true, subtree: true });
  }

  ngOnDestroy() {
    this.labeller?.disconnect();
    if (this.manifest) this.manifest.el.href = this.manifest.href;
  }

  /** "Add to home screen" from the portal installs the owner app (opens /dash), not the supervisor chat. */
  private useAppManifest() {
    const el = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!el) return;
    this.manifest = { el, href: el.getAttribute('href') ?? '' };
    el.href = '/dash.webmanifest';
  }

  logout() {
    this.more.set(false);
    this.p.logout();
    this.router.navigateByUrl('/dash/login');
  }
}

/** Copies each table's column names onto its cells (data-label), for the phone card layout. */
function labelCells(root: Element | null) {
  root?.querySelectorAll('table').forEach((t) => {
    const heads = [...(t.tHead?.rows[0]?.cells ?? [])].map((c) => c.textContent?.trim() ?? '');
    if (!heads.length) return;
    for (const body of [...t.tBodies, ...(t.tFoot ? [t.tFoot] : [])])
      for (const row of [...body.rows])
        [...row.cells].forEach((c, i) => {
          if (c.colSpan > 1) return;
          const l = heads[i] ?? '';
          if (c.dataset['label'] !== l) c.dataset['label'] = l;
        });
  });
}

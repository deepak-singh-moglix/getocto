import { Component, computed, effect, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { fmtDay, inr, JOB, lakh, Portal, when } from './portal';
import type { AlertRow, DealerAccount as Dealer, LabourGrid as Labour, LedgerRow as Row } from '@octo/shared';

/** The full ledger across sites with filters and totals. */
@Component({
  selector: 'pt-money',
  imports: [FormsModule],
  template: `
    <div class="head">
      <div>
        <h1>Money</h1>
        <p>Every rupee recorded · {{ p.rangeLabel() }}</p>
      </div>
      <div class="actions"><a class="btn" [href]="p.reportUrl('ledger', 'csv', site() || null)">⬇ Excel (CSV)</a></div>
    </div>
    <div class="head">
      <select [ngModel]="site()" (ngModelChange)="site.set($event)" aria-label="Site">
        <option value="">All sites</option>
        @for (s of p.me()?.sites ?? []; track s.id) {
          <option [value]="s.id">{{ s.name }}</option>
        }
      </select>
      <div class="seg">
        @for (k of kinds; track k.id) {
          <button [class.on]="kind() === k.id" (click)="kind.set(k.id)">{{ k.label }}</button>
        }
      </div>
      <input type="search" placeholder="Search item, paid to, person" [ngModel]="q()" (ngModelChange)="q.set($event)" style="flex:1;min-width:200px" />
    </div>
    <div class="kpis">
      <div class="kpi hl">
        <span class="k">Spent</span><span class="v">{{ lakh(totals().spent) }}</span
        ><span class="f">{{ totals().count }} entries</span>
      </div>
      <div class="kpi">
        <span class="k">Cash</span><span class="v">{{ lakh(totals().cash) }}</span>
      </div>
      <div class="kpi">
        <span class="k">UPI</span><span class="v">{{ lakh(totals().upi) }}</span>
      </div>
      <div class="kpi">
        <span class="k">Cash given to engineers</span><span class="v">{{ lakh(totals().given) }}</span>
      </div>
    </div>
    <section class="card">
      <div class="tw">
        <table class="ledger">
          <thead>
            <tr>
              <th>When</th>
              <th>Site</th>
              <th>Head</th>
              <th>Item</th>
              <th>Paid to</th>
              <th>Mode</th>
              <th class="hide-sm">By</th>
              <th class="num">Amount</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            @for (e of shown(); track e.id) {
              <tr>
                <td class="nowrap c-when">{{ when(e.at) }}</td>
                <td class="c-site">{{ e.site }}</td>
                <td class="c-head">
                  @if (e.kind === 'IMPREST') {
                    <span class="tag ok">Cash given</span>
                  } @else if (e.personal) {
                    <span class="tag">Personal</span>
                  } @else {
                    {{ e.category }}
                  }
                </td>
                <td class="c-item">
                  {{ e.item }}
                  @if (e.qty) {
                    <span class="sub">{{ e.qty }} {{ e.unit }}</span>
                  }
                </td>
                <td class="c-to">{{ e.paidTo || '–' }}</td>
                <td class="c-mode">{{ e.mode === 'UPI' ? 'UPI' : 'Cash' }}</td>
                <td class="hide-sm c-by">{{ e.by }}</td>
                <td class="num c-amt">
                  <b>{{ inr(e.amount) }}</b>
                </td>
                <td class="c-bill">
                  @if (e.mediaId) {
                    <a [href]="p.media(e.mediaId)" target="_blank">Bill</a>
                  }
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="9" class="empty">{{ rows() ? 'No entries match.' : 'Loading…' }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      @if (filtered().length > shown().length) {
        <p class="center">
          <button class="btn" (click)="limit.set(limit() + 200)">Show more ({{ filtered().length - shown().length }} left)</button>
        </p>
      }
    </section>
  `,
})
export class PortalMoney {
  readonly p = inject(Portal);
  readonly rows = signal<Row[] | null>(null);
  readonly site = signal('');
  readonly kind = signal<'' | 'EXPENSE' | 'IMPREST'>('');
  readonly q = signal('');
  readonly limit = signal(200);
  readonly kinds = [
    { id: '' as const, label: 'All' },
    { id: 'EXPENSE' as const, label: 'Spends' },
    { id: 'IMPREST' as const, label: 'Cash given' },
  ];
  readonly inr = inr;
  readonly lakh = lakh;
  readonly when = when;
  readonly filtered = computed(() => {
    const q = this.q().trim().toLowerCase();
    return (this.rows() ?? []).filter(
      (e) => (!this.kind() || e.kind === this.kind()) && (!q || [e.item, e.paidTo, e.by, e.holder, e.category].some((x) => x?.toLowerCase().includes(q))),
    );
  });
  readonly shown = computed(() => this.filtered().slice(0, this.limit()));
  readonly totals = computed(() => {
    const f = this.filtered();
    const exp = f.filter((e) => e.kind === 'EXPENSE' && !e.personal);
    const sum = (xs: Row[]) => xs.reduce((a, b) => a + b.amount, 0);
    return {
      spent: sum(exp),
      cash: sum(exp.filter((e) => e.mode !== 'UPI')),
      upi: sum(exp.filter((e) => e.mode === 'UPI')),
      given: sum(f.filter((e) => e.kind === 'IMPREST')),
      count: f.length,
    };
  });

  constructor() {
    effect(() => {
      const extra: Record<string, string> = this.site() ? { site: this.site() } : {};
      this.p.from();
      this.p.to();
      this.rows.set(null);
      this.limit.set(200);
      this.p.get<Row[]>('/ledger', true, extra).then((r) => this.rows.set(r));
    });
  }
}

/** Dealer khata: billed, paid, due, with each dealer's statement and share link. */
@Component({
  selector: 'pt-materials',
  imports: [RouterLink],
  template: `
    <div class="head">
      <div>
        <h1>Material & dealers</h1>
        <p>What each dealer billed, what you paid and what is due (all dates).</p>
      </div>
      <div class="actions">
        <a class="btn" [href]="p.reportUrl('dealers', 'csv')">⬇ Dealers (CSV)</a><a class="btn" [href]="p.reportUrl('materials', 'csv')">⬇ Deliveries (CSV)</a>
      </div>
    </div>
    @if (dealers(); as ds) {
      <div class="kpis">
        <div class="kpi hl">
          <span class="k">Due to dealers</span><span class="v">{{ lakh(sum(ds, 'due')) }}</span
          ><span class="f">{{ ds.length }} dealers</span>
        </div>
        <div class="kpi">
          <span class="k">Billed</span><span class="v">{{ lakh(sum(ds, 'billed')) }}</span>
        </div>
        <div class="kpi">
          <span class="k">Paid</span><span class="v">{{ lakh(sum(ds, 'paid')) }}</span>
        </div>
        <div class="kpi">
          <span class="k">Deliveries without a bill amount</span><span class="v">{{ sum(ds, 'unpriced') }}</span
          ><span class="f">{{ sum(ds, 'pending') }} not confirmed yet</span>
        </div>
      </div>
      <section class="card">
        <div class="tw">
          <table>
            <thead>
              <tr>
                <th>Dealer</th>
                <th class="num">Billed</th>
                <th class="num">Paid</th>
                <th class="num">Due</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (d of ds; track d.id) {
                <tr class="click" (click)="open.set(open() === d.id ? null : d.id)">
                  <td>
                    <b>{{ d.name }}</b>
                    @if (d.phone) {
                      <span class="sub">+{{ d.phone }}</span>
                    }
                    @if (d.unpriced || d.pending) {
                      <span class="sub">{{ d.unpriced }} without amount · {{ d.pending }} not confirmed</span>
                    }
                  </td>
                  <td class="num">{{ inr(d.billed) }}</td>
                  <td class="num">{{ inr(d.paid) }}</td>
                  <td class="num">
                    <b [class.neg]="d.due > 0">{{ inr(d.due) }}</b>
                  </td>
                  <td class="nowrap">{{ open() === d.id ? 'Hide ▲' : 'Statement ▼' }}</td>
                </tr>
                @if (open() === d.id) {
                  <tr>
                    <td colspan="5" style="background:var(--p-bg)">
                      @if (d.link) {
                        <p style="margin:0 0 10px">
                          <button class="btn sm" (click)="copy(d.link, $event)">{{ copied() === d.id ? 'Copied ✓' : 'Copy share link for dealer' }}</button>
                          <span class="small muted">Dealer can open it without logging in (30 days).</span>
                        </p>
                      }
                      <table>
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>What</th>
                            <th>Site</th>
                            <th class="num">Bill</th>
                            <th class="num">Paid</th>
                            <th class="num">Balance</th>
                          </tr>
                        </thead>
                        <tbody>
                          @for (r of d.rows; track $index) {
                            <tr>
                              <td class="nowrap">{{ when(r.at) }}</td>
                              <td>{{ r.what }}</td>
                              <td>{{ r.site || '–' }}</td>
                              <td class="num">{{ r.bill != null ? inr(r.bill) : '–' }}</td>
                              <td class="num">{{ r.paid ? inr(r.paid) : '–' }}</td>
                              <td class="num">{{ inr(r.balance) }}</td>
                            </tr>
                          } @empty {
                            <tr>
                              <td colspan="6" class="empty">No entries yet.</td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </td>
                  </tr>
                }
              } @empty {
                <tr>
                  <td colspan="5" class="empty">No dealers yet. Share a dealer's contact card with OCTO on WhatsApp.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
      <p class="small muted">
        Deliveries and material received per site are on each site's <b>Material</b> tab:
        @for (s of p.me()?.sites ?? []; track s.id; let last = $last) {
          <a [routerLink]="['/dash/site', s.id]">{{ s.name }}</a>{{ last ? '' : ', ' }}
        }
      </p>
    } @else {
      <div class="card empty">Loading dealers…</div>
    }
  `,
})
export class PortalMaterials implements OnInit {
  readonly p = inject(Portal);
  readonly dealers = signal<Dealer[] | null>(null);
  readonly open = signal<string | null>(null);
  readonly copied = signal<string | null>(null);
  readonly inr = inr;
  readonly lakh = lakh;
  readonly when = when;

  async ngOnInit() {
    this.dealers.set(await this.p.get<Dealer[]>('/dealers', false));
  }

  sum(ds: Dealer[], k: 'due' | 'billed' | 'paid' | 'unpriced' | 'pending') {
    return ds.reduce((a, d) => a + (k === 'due' ? Math.max(0, d.due) : d[k]), 0);
  }

  async copy(link: string, e: Event) {
    e.stopPropagation();
    await navigator.clipboard?.writeText(link);
    this.copied.set(this.open());
    setTimeout(() => this.copied.set(null), 2000);
  }
}

/** Haazri across sites (heads per day) and subcontractor work. */
@Component({
  selector: 'pt-labour',
  template: `
    <div class="head">
      <div>
        <h1>Labour</h1>
        <p>Morning haazri head count per site · {{ p.rangeLabel() }}</p>
      </div>
      <div class="actions"><a class="btn" [href]="p.reportUrl('labour', 'csv')">⬇ Labour sheet (CSV)</a></div>
    </div>
    @if (d(); as d) {
      <section class="card">
        <div class="tw">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                @for (s of d.sites; track s.id) {
                  <th class="num">{{ s.name }}</th>
                }
                <th class="num">Total</th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.day) {
                <tr>
                  <td class="nowrap">{{ fmtDay(r.day) }}</td>
                  @for (s of d.sites; track s.id) {
                    <td class="num" [class.muted]="r.bySite[s.id] == null">{{ r.bySite[s.id] ?? '–' }}</td>
                  }
                  <td class="num">
                    <b>{{ total(r) }}</b>
                  </td>
                </tr>
              }
            </tbody>
            <tfoot>
              <tr>
                <td>Man-days</td>
                @for (s of d.sites; track s.id) {
                  <td class="num">{{ siteTotal(s.id) }}</td>
                }
                <td class="num">{{ grand() }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
      <section class="card">
        <h2>Subcontractor work and payment requests</h2>
        <div class="tw">
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Site</th>
                <th>Who</th>
                <th>Work / request</th>
                <th class="num">Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              @for (t of d.trades; track $index) {
                <tr>
                  <td class="nowrap">{{ when(t.at) }}</td>
                  <td>{{ t.site }}</td>
                  <td>
                    <b>{{ t.trade }}</b><span class="sub">{{ t.type }}</span>
                  </td>
                  <td>{{ t.kind === 'PAYOUT' ? 'Payment request' : 'Work' }}: {{ t.work || '–' }}</td>
                  <td class="num">
                    {{ t.amount ? inr(t.amount) : '–' }}
                    @if (t.paid) {
                      <span class="sub">paid {{ inr(t.paid) }}</span>
                    }
                  </td>
                  <td>
                    <span class="tag {{ job[t.status]?.tone }}">{{ job[t.status]?.label ?? t.status }}</span>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="6" class="empty">No subcontractor work in these dates.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    } @else {
      <div class="card empty">Loading…</div>
    }
  `,
})
export class PortalLabour {
  readonly p = inject(Portal);
  readonly d = signal<Labour | null>(null);
  readonly inr = inr;
  readonly when = when;
  readonly fmtDay = fmtDay;
  readonly job = JOB;
  /** Newest first, and skip days with no haazri anywhere when the range is long. */
  readonly rows = computed(() => {
    const g = [...(this.d()?.grid ?? [])].reverse();
    return g.length > 14 ? g.filter((r) => Object.values(r.bySite).some((v) => v != null)) : g;
  });

  constructor() {
    effect(() => {
      this.p.from();
      this.p.to();
      this.p.get<Labour>('/labour').then((d) => this.d.set(d));
    });
  }

  total(r: { bySite: Record<string, number | null> }) {
    return Object.values(r.bySite).reduce<number>((a, v) => a + (v ?? 0), 0);
  }
  siteTotal(id: string) {
    return (this.d()?.grid ?? []).reduce((a, r) => a + (r.bySite[id] ?? 0), 0);
  }
  grand() {
    return (this.d()?.grid ?? []).reduce((a, r) => a + this.total(r), 0);
  }
}

/** Private alerts: duplicate bills, reused UTRs, rate spikes, disputes. */
@Component({
  selector: 'pt-alerts',
  template: `
    <div class="head">
      <div>
        <h1>Alerts</h1>
        <p>Only you see these: duplicate bills, reused UPI references, unusual rates, dealer disputes and budget warnings.</p>
      </div>
    </div>
    @if (rows(); as rows) {
      <section class="card">
        @for (a of rows; track a.id) {
          <div style="padding:12px 0;border-bottom:1px solid var(--p-line)">
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
              <b>{{ label(a.kind) }}</b><span class="tag" [class.warn]="a.status === 'OPEN'" [class.ok]="a.status === 'APPROVED' || a.status === 'REJECTED'">{{
                a.status === 'OPEN' ? 'Open' : a.status === 'APPROVED' ? 'Approved' : a.status === 'INFO' ? 'For your information' : 'Removed'
              }}</span
              ><span class="small muted">{{ when(a.at) }}</span>
            </div>
            <p style="margin:6px 0 0;white-space:pre-line;color:var(--p-ink-2)">{{ a.message }}</p>
          </div>
        } @empty {
          <p class="empty">All clear. Nothing suspicious found.</p>
        }
      </section>
    } @else {
      <div class="card empty">Loading…</div>
    }
  `,
})
export class PortalAlerts implements OnInit {
  readonly p = inject(Portal);
  readonly rows = signal<AlertRow[] | null>(null);
  readonly when = when;

  async ngOnInit() {
    this.rows.set(await this.p.get<AlertRow[]>('/alerts', false));
  }

  label(k: string) {
    return (
      (
        {
          DUPLICATE_BILL: '🧾 Duplicate bill',
          DUPLICATE_UTR: '🔁 UPI reference used twice',
          RATE_SPIKE: '📈 Unusual rate',
          DISPUTE: '⚠️ Delivery dispute',
          BUDGET: '💰 Budget',
        } as Record<string, string>
      )[k] ?? k
    );
  }
}

/** Download any report for any dates and sites. */
@Component({
  selector: 'pt-reports',
  imports: [FormsModule],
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

import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { fmtDay, INDENT, inr, JOB, lakh, Portal, RECEIPT, Shares, Trend, when } from './portal';
import type { BudgetView, SiteDetail as SiteData } from '@octo/shared';
import { PtBudget } from './budget';
import { PtWages } from './wages';

type Tab = 'summary' | 'money' | 'material' | 'labour' | 'progress' | 'bills';

/** One site in full: money, material, labour, subcontractors, daily progress and client bills. */
@Component({
  selector: 'pt-site',
  imports: [Trend, Shares, FormsModule, PtBudget, PtWages],
  template: `
    @if (d(); as d) {
      <div class="head">
        <div>
          <h1>🏗 {{ d.site.name }}</h1>
          <p>
            {{ p.rangeLabel() }} ·
            @for (s of d.site.supervisors; track s.phone; let last = $last) {
              <a [href]="'https://wa.me/' + s.phone" target="_blank" rel="noopener">{{ s.name }}</a>{{ last ? '' : ', ' }}
            } @empty {
              No supervisor yet
            }
          </p>
        </div>
        <div class="actions">
          <a class="btn" [href]="p.reportUrl('ledger', 'csv', d.site.id)">⬇ Excel (CSV)</a>
          <a class="btn primary" [href]="p.reportUrl('summary', 'pdf', d.site.id)">⬇ PDF report</a>
        </div>
      </div>

      <div class="kpis">
        <div class="kpi hl">
          <span class="k">Spend</span><span class="v">{{ lakh(d.kpis.spend) }}</span
          ><span class="f">Cash {{ lakh(d.kpis.cash) }} · UPI {{ lakh(d.kpis.upi) }}</span>
        </div>
        <div class="kpi">
          <span class="k">With engineers now</span><span class="v" [class.neg]="d.kpis.cashWithEngineers < 0">{{ lakh(d.kpis.cashWithEngineers) }}</span
          ><span class="f">{{ lakh(d.kpis.imprest) }} given in these dates</span>
        </div>
        <div class="kpi">
          <span class="k">Deliveries</span><span class="v">{{ d.kpis.deliveries }}</span
          ><span class="f" [class.neg]="d.kpis.disputed > 0">{{ d.kpis.disputed }} disputed</span>
        </div>
        <div class="kpi">
          <span class="k">Labour</span><span class="v">{{ d.kpis.manDays }}</span
          ><span class="f">man-days</span>
        </div>
        <div class="kpi">
          <span class="k">Progress</span
          ><span class="v"
            >{{ d.kpis.progressDays }}<small class="muted">/{{ d.range.days }}</small></span
          ><span class="f">{{ d.kpis.photos }} photos</span>
        </div>
      </div>

      <div class="tabs" role="tablist">
        @for (t of tabs; track t.id) {
          <button [class.on]="tab() === t.id" (click)="tab.set(t.id)" role="tab">{{ t.label }}</button>
        }
      </div>

      @switch (tab()) {
        @case ('summary') {
          @if (d.budget || p.me()?.role === 'OWNER') {
            <pt-budget [siteId]="d.site.id" [siteName]="d.site.name" [view]="d.budget" [owner]="p.me()?.role === 'OWNER'" (saved)="onBudget($event)" />
          }
          <div class="grid g2">
            <section class="card">
              <h2>Spend per day</h2>
              <pt-trend [data]="d.trend" />
            </section>
            <section class="card">
              <h2>Where the money went</h2>
              <pt-shares [items]="d.categories" />
            </section>
          </div>
          <div class="grid g2">
            <section class="card">
              <h2>Cash with engineers</h2>
              <div class="tw">
                <table>
                  <thead>
                    <tr>
                      <th>Engineer</th>
                      <th class="num">Given</th>
                      <th class="num">Spent</th>
                      <th class="num">Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (w of d.engineers; track w.engineer) {
                      <tr>
                        <td>
                          <b>{{ w.engineer }}</b>
                        </td>
                        <td class="num">{{ inr(w.given) }}</td>
                        <td class="num">{{ inr(w.spent) }}</td>
                        <td class="num" [class.neg]="w.balance < 0">{{ inr(w.balance) }}</td>
                      </tr>
                    } @empty {
                      <tr>
                        <td colspan="4" class="empty">No cash handed out on this site.</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </section>
            <section class="card">
              <h2>Latest progress</h2>
              @if (d.progress[0]; as pr) {
                <p class="small muted" style="margin:0 0 6px">{{ fmtDay(pr.date) }} · by {{ pr.by.join(', ') }}</p>
                <ul style="margin:0;padding-left:18px">
                  @for (w of pr.work; track w) {
                    <li>{{ w }}</li>
                  } @empty {
                    <li class="muted">No work note</li>
                  }
                </ul>
                @if (pr.photos.length) {
                  <div class="photos" style="margin-top:10px">
                    @for (ph of pr.photos.slice(0, 4); track ph) {
                      <a [href]="p.media(ph)" target="_blank"><img [src]="p.media(ph)" alt="Site photo" loading="lazy" /></a>
                    }
                  </div>
                }
              } @else {
                <p class="empty">No progress reported in these dates.</p>
              }
            </section>
          </div>
        }
        @case ('money') {
          <section class="card">
            <div class="ch">
              <h2>Every entry</h2>
              <input class="r" type="search" placeholder="Search item, paid to, person" [ngModel]="q()" (ngModelChange)="q.set($event)" />
            </div>
            <div class="tw">
              <table class="ledger">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Head</th>
                    <th>Item</th>
                    <th>Paid to</th>
                    <th>Mode</th>
                    <th>By</th>
                    <th class="num">Amount</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  @for (e of entries(); track e.id) {
                    <tr>
                      <td class="nowrap c-when">{{ when(e.at) }}</td>
                      <td class="c-head">
                        @if (e.kind === 'IMPREST') {
                          <span class="tag ok">Cash given</span>
                        } @else {
                          {{ e.category }}
                        }
                      </td>
                      <td class="c-item">
                        {{ e.item }}
                        @if (e.qty) {
                          <span class="sub">{{ e.qty }} {{ e.unit }}</span>
                        }
                        @if (e.flags.length) {
                          <span class="tag warn">{{ e.flags.join(', ') }}</span>
                        }
                      </td>
                      <td class="c-to">{{ e.paidTo || '–' }}</td>
                      <td class="c-mode">{{ e.mode === 'UPI' ? 'UPI' : 'Cash' }}</td>
                      <td class="c-by">{{ e.by }}</td>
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
                      <td colspan="8" class="empty">No entries in these dates.</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        }
        @case ('material') {
          <div class="grid g2">
            <section class="card">
              <h2>Material received</h2>
              <p class="small muted" style="margin:-6px 0 8px">Confirmed by the dealer</p>
              <div class="tw">
                <table>
                  <thead>
                    <tr>
                      <th>Material</th>
                      <th class="num">Quantity</th>
                      <th class="num">Deliveries</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (m of d.materials.received; track m.material + m.unit) {
                      <tr>
                        <td>
                          <b>{{ m.material }}</b>
                        </td>
                        <td class="num">{{ m.qty }} {{ m.unit }}</td>
                        <td class="num">{{ m.deliveries }}</td>
                      </tr>
                    } @empty {
                      <tr>
                        <td colspan="3" class="empty">No confirmed deliveries.</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </section>
            <section class="card">
              <h2>Indents, transfers and rentals</h2>
              @for (i of d.materials.indents; track i.number) {
                <p style="margin:0 0 8px">
                  📝 #{{ i.number }} {{ i.items }} <span class="tag {{ indent[i.status]?.tone }}">{{ indent[i.status]?.label ?? i.status }}</span><span
                    class="sub small muted"
                    >{{ i.by }} · {{ when(i.at) }}{{ i.dealer ? ' · ' + i.dealer : '' }}</span
                  >
                </p>
              }
              @for (t of d.materials.transfers; track $index) {
                <p style="margin:0 0 8px">
                  🚚 {{ t.items }} {{ t.direction === 'in' ? 'from ' + t.from : 'to ' + t.to }}
                  <span class="tag" [class.ok]="t.status === 'RECEIVED'">{{ t.status === 'RECEIVED' ? 'Received' : 'On the way' }}</span>
                </p>
              }
              @for (r of d.materials.rentals; track $index) {
                <p style="margin:0 0 8px">
                  ⏱ {{ r.qty }} {{ r.item }} on hire{{ r.vendor ? ' from ' + r.vendor : '' }}: {{ r.days }} days, {{ inr(r.accrued) }} ({{ inr(r.perDay) }}/day)
                  @if (r.returned) {
                    <span class="tag ok">Returned</span>
                  }
                </p>
              }
              @if (!d.materials.indents.length && !d.materials.transfers.length && !d.materials.rentals.length) {
                <p class="empty">None in these dates.</p>
              }
            </section>
          </div>
          <section class="card">
            <h2>Deliveries</h2>
            <div class="tw">
              <table>
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Dealer</th>
                    <th>Items</th>
                    <th>Challan</th>
                    <th class="num">Bill</th>
                    <th>Status</th>
                    <th>By</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  @for (m of d.materials.deliveries; track m.id) {
                    <tr>
                      <td class="nowrap">{{ when(m.at) }}</td>
                      <td>
                        <b>{{ m.dealer }}</b>
                      </td>
                      <td>
                        {{ m.items }}
                        @if (m.dispute) {
                          <span class="sub neg">“{{ m.dispute }}”</span>
                        }
                      </td>
                      <td>{{ m.challan || '–' }}</td>
                      <td class="num">{{ m.amount ? inr(m.amount) : '–' }}</td>
                      <td>
                        <span class="tag {{ receipt[m.status]?.tone }}">{{ receipt[m.status]?.label ?? m.status }}</span>
                      </td>
                      <td>{{ m.by }}</td>
                      <td>
                        @if (m.mediaId) {
                          <a [href]="p.media(m.mediaId)" target="_blank">Challan</a>
                        }
                      </td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="8" class="empty">No deliveries in these dates.</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        }
        @case ('labour') {
          <pt-wages [siteId]="d.site.id" [owner]="p.me()?.role === 'OWNER'" />
          <div class="grid g2">
            <section class="card">
              <h2>Haazri (attendance)</h2>
              <div class="tw">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th class="num">Heads</th>
                      <th>Present</th>
                      <th>Photo</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (a of d.labour.days; track a.date) {
                      <tr>
                        <td class="nowrap">{{ fmtDay(a.date) }}</td>
                        <td class="num">
                          <b>{{ a.heads }}</b>
                        </td>
                        <td>
                          {{ a.present.join(', ') || '–' }}<span class="sub">{{ a.by }}{{ a.located ? ' · 📍 at site' : '' }}</span>
                        </td>
                        <td>
                          @if (a.photos[0]) {
                            <a [href]="p.media(a.photos[0])" target="_blank">Photo</a>
                          }
                        </td>
                      </tr>
                    } @empty {
                      <tr>
                        <td colspan="4" class="empty">No haazri in these dates.</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </section>
            <section class="card">
              <h2>Workers</h2>
              <div class="tw">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Type</th>
                      <th class="num">Rate/day</th>
                      <th class="num">Days present</th>
                      <th class="num">Earned</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (w of d.labour.workers; track w.name) {
                      <tr>
                        <td>
                          <b>{{ w.name }}</b>
                        </td>
                        <td>{{ w.kind }}</td>
                        <td class="num">{{ inr(w.rate) }}</td>
                        <td class="num">{{ w.days }}</td>
                        <td class="num">{{ inr(w.days * w.rate) }}</td>
                      </tr>
                    } @empty {
                      <tr>
                        <td colspan="5" class="empty">No workers added.</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </section>
          </div>
          <section class="card">
            <h2>Subcontractors</h2>
            <div class="tw">
              <table>
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Who</th>
                    <th>Work / request</th>
                    <th class="num">Amount</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  @for (t of d.labour.trades; track $index) {
                    <tr>
                      <td class="nowrap">{{ when(t.at) }}</td>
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
                      <td>
                        @if (t.mediaId) {
                          <a [href]="p.media(t.mediaId)" target="_blank">Photo</a>
                        }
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
        }
        @case ('progress') {
          <section class="card">
            <h2>Day by day</h2>
            <div class="tl">
              @for (pr of d.progress; track pr.date) {
                <div class="tl-item">
                  <div class="tl-date">{{ fmtDay(pr.date) }}</div>
                  <div class="tl-body">
                    <ul>
                      @for (w of pr.work; track w) {
                        <li>{{ w }}</li>
                      } @empty {
                        <li class="muted">No work note</li>
                      }
                    </ul>
                    @if (pr.notes.length) {
                      <div class="note">{{ pr.notes.join(' · ') }}</div>
                    }
                    <div class="people small muted">
                      @if (pr.mistri != null) {
                        <span>{{ pr.mistri }} mistri</span>
                      }
                      @if (pr.beldar != null) {
                        <span>{{ pr.beldar }} beldar</span>
                      }
                      @if (pr.other) {
                        <span>{{ pr.other }} other</span>
                      }
                      <span>by {{ pr.by.join(', ') }}</span>
                    </div>
                    @if (pr.photos.length) {
                      <div class="photos">
                        @for (ph of pr.photos; track ph) {
                          <a [href]="p.media(ph)" target="_blank"><img [src]="p.media(ph)" alt="Site photo" loading="lazy" /></a>
                        }
                      </div>
                    }
                  </div>
                </div>
              } @empty {
                <p class="empty">No progress reported in these dates.</p>
              }
            </div>
          </section>
        }
        @case ('bills') {
          <section class="card">
            <h2>Client RA bills</h2>
            <p class="small muted" style="margin:-6px 0 10px">Ask OCTO on WhatsApp: “{{ d.site.name }} ka RA bill banao”.</p>
            <div class="tw">
              <table>
                <thead>
                  <tr>
                    <th>Bill</th>
                    <th>Period</th>
                    <th class="num">Previous</th>
                    <th class="num">This bill</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  @for (b of d.raBills; track b.number) {
                    <tr>
                      <td>
                        <b>RA #{{ b.number }}</b
                        ><span class="sub">{{ when(b.at) }}</span>
                      </td>
                      <td>{{ fmtDay(b.from.slice(0, 10)) }} – {{ fmtDay(b.to.slice(0, 10)) }}</td>
                      <td class="num">{{ inr(b.previous) }}</td>
                      <td class="num">
                        <b>{{ inr(b.claim) }}</b>
                      </td>
                      <td>
                        @if (b.mediaId) {
                          <a [href]="p.media(b.mediaId)" target="_blank">PDF</a>
                        }
                      </td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="5" class="empty">No RA bills yet.</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        }
      }
    } @else if (error()) {
      <div class="card empty">{{ error() }}</div>
    } @else {
      <div class="card empty">Loading site…</div>
    }
  `,
})
export class PortalSite {
  readonly id = input.required<string>();
  readonly p = inject(Portal);
  readonly d = signal<SiteData | null>(null);
  readonly error = signal('');
  readonly tab = signal<Tab>('summary');
  readonly q = signal('');
  readonly tabs: { id: Tab; label: string }[] = [
    { id: 'summary', label: 'Summary' },
    { id: 'money', label: 'Money' },
    { id: 'material', label: 'Material' },
    { id: 'labour', label: 'Labour' },
    { id: 'progress', label: 'Progress & photos' },
    { id: 'bills', label: 'Client bills' },
  ];
  readonly inr = inr;
  readonly lakh = lakh;
  readonly when = when;
  readonly fmtDay = fmtDay;
  readonly receipt = RECEIPT;
  readonly job = JOB;
  readonly indent = INDENT;
  readonly entries = computed(() => {
    const q = this.q().trim().toLowerCase();
    const rows = this.d()?.entries ?? [];
    return q ? rows.filter((e) => [e.item, e.paidTo, e.by, e.category].some((x) => x?.toLowerCase().includes(q))) : rows;
  });

  constructor() {
    let last = '';
    effect(() => {
      const id = this.id();
      this.p.from();
      this.p.to();
      if (id !== last) {
        this.d.set(null);
        this.tab.set('summary');
        last = id;
      }
      this.load(id);
    });
  }

  onBudget(v: BudgetView | null) {
    const d = this.d();
    if (d) this.d.set({ ...d, budget: v });
  }

  async load(id: string) {
    try {
      this.d.set(await this.p.get<SiteData>(`/site/${id}`));
      this.error.set('');
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'Could not load this site.');
    }
  }
}

import { Component, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PtLanguage } from './language';
import { inr, lakh, Portal, Shares, Trend } from './portal';
import type { Overview, OverviewSite as SiteRow } from '@octo/shared';

/** All sites side by side for the chosen dates, and what needs attention. */
@Component({
  selector: 'pt-overview',
  imports: [RouterLink, Trend, Shares, PtLanguage],
  template: `
    <div class="head">
      <div>
        <h1>Namaste, {{ p.me()?.name }}</h1>
        <p>{{ p.me()?.sites?.length }} sites · {{ p.rangeLabel() }}</p>
      </div>
      <div class="actions">
        <a class="btn" [href]="p.reportUrl('summary', 'pdf')">⬇ PDF report</a>
      </div>
    </div>

    @if (d(); as d) {
      <div class="kpis">
        <div class="kpi hl">
          <span class="k">Total spend</span><span class="v">{{ lakh(d.kpis.spend) }}</span
          ><span class="f">avg {{ inr(d.kpis.avgPerDay) }} a day</span>
        </div>
        <div class="kpi">
          <span class="k">Cash · UPI</span><span class="v">{{ lakh(d.kpis.cash) }}</span
          ><span class="f">UPI {{ lakh(d.kpis.upi) }}</span>
        </div>
        <div class="kpi">
          <span class="k">Cash with engineers now</span><span class="v" [class.neg]="d.kpis.cashWithEngineers < 0">{{ lakh(d.kpis.cashWithEngineers) }}</span
          ><span class="f">{{ lakh(d.kpis.imprest) }} given in these dates</span>
        </div>
        <div class="kpi">
          <span class="k">Deliveries</span><span class="v">{{ d.kpis.deliveries }}</span
          ><span class="f" [class.neg]="d.kpis.disputed > 0">{{ d.kpis.disputed }} disputed</span>
        </div>
        <div class="kpi">
          <span class="k">Labour</span><span class="v">{{ d.kpis.manDays }}</span
          ><span class="f">man-days from haazri</span>
        </div>
        <div class="kpi">
          <span class="k">Progress reports</span><span class="v">{{ d.kpis.progressDays }}</span
          ><span class="f">of {{ d.range.days * d.sites.length }} site-days</span>
        </div>
      </div>

      @if (d.attention.length) {
        <section class="card">
          <div class="ch">
            <h2>Needs your attention</h2>
            <span class="r tag warn">{{ d.attention.length }}</span>
          </div>
          <div class="attn">
            @for (a of d.attention; track $index) {
              <a [routerLink]="a.link ?? null" [class.alert]="a.kind === 'alert'">{{ icon(a.kind) }} {{ a.text }}</a>
            }
          </div>
        </section>
      }

      <div class="sites">
        @for (s of d.sites; track s.id) {
          <a class="card site" [routerLink]="['/dash/site', s.id]">
            <div class="top">
              <h3>🏗 {{ s.name }}</h3>
              <span class="amt">{{ lakh(s.spend) }}</span>
            </div>
            <div class="facts">
              <span
                >Cash <b>{{ inr(s.cash) }}</b></span
              >
              <span
                >UPI <b>{{ inr(s.upi) }}</b></span
              >
              <span
                >With engineers <b [class.neg]="s.cashWithEngineers < 0">{{ inr(s.cashWithEngineers) }}</b></span
              >
              <span
                >Deliveries <b>{{ s.deliveries }}</b>
                @if (s.disputed) {
                  <span class="tag bad">{{ s.disputed }} disputed</span>
                }
              </span>
              <span
                >Labour today <b>{{ s.labourToday ?? '–' }}</b></span
              >
              <span
                >Progress <b>{{ s.progressDays }}/{{ d.range.days }}</b> days</span
              >
            </div>
            @if (s.budget; as b) {
              <div class="budget" [attr.aria-label]="'Budget ' + b.pct + '% used'">
                <div class="bt">
                  <span
                    >{{ b.label === 'Total' ? 'Budget' : b.label + ' budget' }} <b>{{ b.pct }}%</b></span
                  ><span class="muted">{{ lakh(b.spent) }} / {{ lakh(b.budget) }}</span>
                </div>
                <div class="bb">
                  <span [class.warn]="b.pct >= 80 && b.pct < 100" [class.bad]="b.pct >= 100" [style.width.%]="b.pct > 100 ? 100 : b.pct"></span>
                </div>
              </div>
            }
            @if (s.lastProgress) {
              <div class="note">
                <b>{{ s.lastProgress.date === today ? 'Today' : s.lastProgress.date }}:</b> {{ s.lastProgress.work || 'Update received, no work note' }}
              </div>
            }
            @if (s.flags.length) {
              <div class="flags">
                @for (f of s.flags; track f) {
                  <span class="tag warn">{{ f }}</span>
                }
              </div>
            }
            <span class="small" style="color:var(--p-brand);font-weight:650">Open site →</span>
          </a>
        }
      </div>

      <div class="grid g2">
        <section class="card">
          <div class="ch">
            <h2>Spend per day</h2>
            <span class="r muted small">all sites</span>
          </div>
          <pt-trend [data]="d.trend" />
        </section>
        <section class="card">
          <h2>Where the money went</h2>
          <pt-shares [items]="d.categories" />
        </section>
      </div>

      @if (d.sites.length > 1) {
        <section class="card">
          <h2>Sites compared</h2>
          <div class="tw">
            <table>
              <thead>
                <tr>
                  <th>Site</th>
                  <th class="num">Spend</th>
                  <th class="num">Cash</th>
                  <th class="num">UPI</th>
                  <th class="num">With engineers</th>
                  <th class="num">Deliveries</th>
                  <th class="num">Man-days</th>
                  <th class="num">Progress days</th>
                </tr>
              </thead>
              <tbody>
                @for (s of d.sites; track s.id) {
                  <tr class="click" [routerLink]="['/dash/site', s.id]">
                    <td>
                      <b>{{ s.name }}</b>
                    </td>
                    <td class="num">{{ inr(s.spend) }}</td>
                    <td class="num">{{ inr(s.cash) }}</td>
                    <td class="num">{{ inr(s.upi) }}</td>
                    <td class="num" [class.neg]="s.cashWithEngineers < 0">{{ inr(s.cashWithEngineers) }}</td>
                    <td class="num">{{ s.deliveries }}</td>
                    <td class="num">{{ s.manDays }}</td>
                    <td class="num">{{ s.progressDays }}</td>
                  </tr>
                }
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td class="num">{{ inr(d.kpis.spend) }}</td>
                  <td class="num">{{ inr(d.kpis.cash) }}</td>
                  <td class="num">{{ inr(d.kpis.upi) }}</td>
                  <td class="num">{{ inr(d.kpis.cashWithEngineers) }}</td>
                  <td class="num">{{ d.kpis.deliveries }}</td>
                  <td class="num">{{ d.kpis.manDays }}</td>
                  <td class="num">{{ d.kpis.progressDays }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      }
    } @else if (error()) {
      <div class="card empty">{{ error() }}</div>
    } @else {
      <div class="card empty">Loading your sites…</div>
    }
    <pt-language />
  `,
})
export class PortalOverview {
  readonly p = inject(Portal);
  readonly d = signal<Overview | null>(null);
  readonly error = signal('');
  readonly inr = inr;
  readonly lakh = lakh;
  readonly today = new Date().toLocaleDateString('en-CA');

  constructor() {
    effect(() => {
      this.p.from();
      this.p.to();
      this.load();
    });
  }

  async load() {
    try {
      this.d.set(await this.p.get<Overview>('/overview'));
      this.error.set('');
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'Could not load.');
    }
  }

  icon(kind: string) {
    return ({ site: '🏗', upi: '📲', trade: '🔧', indent: '📝', alert: '🔒', budget: '💰' } as Record<string, string>)[kind] ?? '•';
  }
}

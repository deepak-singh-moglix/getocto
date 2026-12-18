import { Component, input } from '@angular/core';
import { Icon } from './icons';
import type { Feature } from './site-data';

/**
 * Product previews for the website, drawn in HTML in the style of the real owner portal.
 * They only show features OCTO has; the figures are sample data and are labelled as such.
 */

/** WhatsApp-style bubbles. */
@Component({
  selector: 'octo-chat',
  template: `
    @for (m of messages(); track $index) {
      <div class="bub" [class.me]="m.from === 'me'" [class.octo]="m.from === 'octo'">{{ m.text }}</div>
    }
  `,
  host: { style: 'display:contents' },
})
export class ChatMock {
  readonly messages = input.required<Feature['chat']>();
}

/** A phone showing an OCTO chat. */
@Component({
  selector: 'octo-phone',
  imports: [ChatMock],
  template: `
    <div class="phone" role="img" [attr.aria-label]="label()">
      <div class="phone-top">
        <span class="av">OC</span>
        <div>OCTO<small>Site ledger · online</small></div>
      </div>
      <div class="chat"><octo-chat [messages]="messages()" /></div>
    </div>
  `,
})
export class PhoneMock {
  readonly messages = input.required<Feature['chat']>();
  readonly label = input('Example OCTO chat on WhatsApp');
}

/** The owner portal: totals, sites against budget, latest entries. */
@Component({
  selector: 'octo-dash-preview',
  imports: [Icon],
  template: `
    <div
      class="frame"
      role="img"
      aria-label="OCTO owner dashboard with sample data: spend this month, cash with engineers, dealer dues and sites against budget"
    >
      <div class="frame-bar"><i></i><i></i><i></i><span>getocto.in/dash</span></div>
      <div class="dp">
        <div class="dp-head">
          <div><b>Overview</b><small>December · 3 sites</small></div>
          <span class="pill">Sample data</span>
        </div>
        <div class="dp-kpis">
          @for (k of kpis; track k.l) {
            <div class="dp-kpi" [class.warn]="k.warn">
              <small>{{ k.l }}</small><b>{{ k.v }}</b
              ><em>{{ k.s }}</em>
            </div>
          }
        </div>
        <div class="dp-cols">
          <div class="dp-card">
            <div class="dp-t">Sites against budget</div>
            @for (s of sites; track s.n) {
              <div class="dp-site">
                <div class="dp-row">
                  <span>{{ s.n }}</span><span
                    >{{ s.spent }} <small>of {{ s.budget }}</small></span
                  >
                </div>
                <div class="bar">
                  <span [style.width.%]="s.pct > 100 ? 100 : s.pct" [class.amber]="s.pct >= 80 && s.pct < 100" [class.red]="s.pct >= 100"></span>
                </div>
              </div>
            }
          </div>
          <div class="dp-card">
            <div class="dp-t">Latest entries</div>
            @for (e of entries; track e.t) {
              <div class="dp-entry">
                <span class="dp-ic"><octo-icon [name]="e.i" /></span>
                <div>
                  <b>{{ e.t }}</b><small>{{ e.s }}</small>
                </div>
                <span class="amt">{{ e.a }}</span>
              </div>
            }
          </div>
        </div>
      </div>
    </div>
  `,
})
export class DashPreview {
  readonly kpis = [
    { l: 'Spent this month', v: '₹18.4 L', s: '+₹42,300 today', warn: false },
    { l: 'Cash with engineers', v: '₹2,35,000', s: '4 engineers', warn: false },
    { l: 'Due to dealers', v: '₹6,10,500', s: '7 dealers', warn: false },
    { l: 'Alerts', v: '3', s: '1 reused bill', warn: true },
  ];
  readonly sites = [
    { n: 'Jhatikara', spent: '₹7.2 L', budget: '₹10 L', pct: 72 },
    { n: 'Sector 57', spent: '₹8.6 L', budget: '₹9.5 L', pct: 91 },
    { n: 'Dwarka', spent: '₹2.6 L', budget: '₹6 L', pct: 43 },
  ];
  readonly entries = [
    { i: 'package', t: '200 bori cement', s: 'Rakesh Traders · dealer confirmed', a: '₹76,000' },
    { i: 'phone', t: 'UPI to Sharma Hardware', s: 'Jhatikara · UTR checked', a: '₹18,400' },
    { i: 'mic', t: 'Diesel for JCB', s: 'Sector 57 · voice note', a: '₹4,200' },
  ];
}

/** A fraud alert as the owner sees it. */
@Component({
  selector: 'octo-alert-preview',
  imports: [Icon],
  template: `
    <div class="ap" role="img" aria-label="Example alert: a bill photo that matches one sent earlier">
      <div class="ap-head">
        <span class="ap-ic"><octo-icon name="alert" /></span>
        <div><b>Bill photo sent before</b><small>Sector 57 · Ramesh (supervisor)</small></div>
      </div>
      <div class="ap-imgs">
        <div><span>Today</span><b>₹3,800</b></div>
        <div><span>3 Dec</span><b>₹3,800</b></div>
      </div>
      <p>This parchi matches one booked on 3 Dec, even though it was re-shot.</p>
      <div class="ap-btns"><span>View both</span><span>Approve</span><span class="pri">Reverse entry</span></div>
    </div>
  `,
})
export class AlertPreview {}

/** The weekly hafta sheet. */
@Component({
  selector: 'octo-hafta-preview',
  template: `
    <div class="hp" role="img" aria-label="Example weekly wage sheet for a site">
      <div class="hp-head">
        <div><b>Hafta · Jhatikara</b><small>7–13 Dec · pay day Saturday</small></div>
        <span class="pill good">Approved</span>
      </div>
      @for (r of rows; track r.n) {
        <div class="hp-row">
          <div>
            <b>{{ r.n }}</b><small>{{ r.d }}</small>
          </div>
          <span>{{ r.a }}</span>
        </div>
      }
      <div class="hp-total"><span>To pay · 14 workers</span><b>₹62,450</b></div>
    </div>
  `,
})
export class HaftaPreview {
  readonly rows = [
    { n: 'Mohan (mistri)', d: '6 days × ₹900 − ₹1,000 advance', a: '₹4,400' },
    { n: 'Shyam (beldar)', d: '5 days × ₹600', a: '₹3,000' },
    { n: 'Raju (beldar)', d: '6 days × ₹600 − ₹500 advance', a: '₹3,100' },
  ];
}

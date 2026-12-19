import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Seo } from '../seo';
import { Icon } from '../icons';

@Component({
  selector: 'octo-pricing',
  imports: [RouterLink, Icon],
  template: `
    <section class="hero">
      <div class="wrap narrow center">
        <h1>Priced by your sites, not your people</h1>
        <p class="lead">Every plan includes unlimited supervisors, dealers and subcontractors on WhatsApp. Start with one site, and add sites as you grow.</p>
      </div>
    </section>
    <section style="padding-top:0">
      <div class="wrap">
        <div class="grid g3">
          @for (t of tiers; track t.name) {
            <div class="card price" [class.hl]="t.hl">
              @if (t.hl) {
                <span class="badge">Most popular</span>
              }
              <h2 style="font-size:1.35rem;margin:0">{{ t.name }}</h2>
              <p class="muted" style="margin:4px 0 0">{{ t.for }}</p>
              <div class="amt">{{ t.price }}</div>
              <p class="muted" style="font-size:.88rem;margin:0">{{ t.note }}</p>
              <ul>
                @for (f of t.features; track f) {
                  <li><octo-icon name="check" /> {{ f }}</li>
                }
              </ul>
              <a class="btn" [class.btn-ghost]="!t.hl" [routerLink]="t.cta === 'Talk to sales' ? '/enterprise' : '/contact'">{{ t.cta }}</a>
            </div>
          }
        </div>
        <p class="center muted" style="margin-top:22px;font-size:.92rem">
          Prices are shared on a short call, based on your number of sites. WhatsApp Business messaging charges from Meta may apply as per their pricing.
        </p>
      </div>
    </section>

    <section class="alt">
      <div class="wrap">
        <div class="sec-head center"><h2>Compare plans</h2></div>
        <div class="table-scroll">
          <table class="cmp plans">
            <thead>
              <tr>
                <th></th>
                <th>Starter</th>
                <th>Growth</th>
                <th>Enterprise</th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows; track r[0]) {
                <tr>
                  <td>{{ r[0] }}</td>
                  @for (c of r.slice(1); track $index) {
                    <td>
                      @if (c === 'y') {
                        <span class="yes" aria-label="Included"><octo-icon name="check" size="18" /></span>
                      } @else if (c === 'n') {
                        <span class="no" aria-label="Not included">—</span>
                      } @else {
                        {{ c }}
                      }
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <section class="faq">
      <div class="wrap narrow">
        <div class="sec-head center"><h2>Pricing questions</h2></div>
        @for (f of faqs; track f.q) {
          <details>
            <summary>{{ f.q }}</summary>
            <p>{{ f.a }}</p>
          </details>
        }
      </div>
    </section>
  `,
})
export class PricingPage {
  readonly tiers = [
    {
      name: 'Starter',
      for: 'For 1–2 sites',
      price: 'Quote on a call',
      note: 'For a single builder getting started.',
      hl: false,
      cta: 'Get pricing',
      features: [
        'Site cash & imprest',
        'UPI screenshot capture',
        'Material deliveries with dealer confirmation',
        'Daily 7 PM owner summary',
        'Hindi voice notes & bill photos',
      ],
    },
    {
      name: 'Growth',
      for: 'For 3–10 sites',
      price: 'Quote on a call',
      note: 'For contractors running several sites.',
      hl: true,
      cta: 'Get pricing',
      features: [
        'Everything in Starter',
        'Site budgets with alerts',
        'Haazri & weekly hafta sheets',
        'Dealer khata with share links',
        'Subcontractor verification & payouts',
        'Fraud alerts',
        'Client RA bill PDFs',
        'Web dashboard & CSV export',
      ],
    },
    {
      name: 'Enterprise',
      for: 'For 10+ sites or several companies',
      price: 'Custom',
      note: 'For larger contractors with their own processes.',
      hl: false,
      cta: 'Talk to sales',
      features: [
        'Everything in Growth',
        'Your own WhatsApp Business number',
        'Custom reports & exports',
        'Set-up and training with your team',
        'Priority support',
      ],
    },
  ];
  readonly rows: string[][] = [
    ['Sites', '1–2', '3–10', '10+'],
    ['Supervisors, dealers, subcontractors', 'Unlimited', 'Unlimited', 'Unlimited'],
    ['Site cash, UPI & material', 'y', 'y', 'y'],
    ['Dealer confirmation', 'y', 'y', 'y'],
    ['7 PM owner summary', 'y', 'y', 'y'],
    ['Site budgets & alerts', 'n', 'y', 'y'],
    ['Haazri & weekly hafta', 'n', 'y', 'y'],
    ['Fraud alerts', 'n', 'y', 'y'],
    ['Client RA bills', 'n', 'y', 'y'],
    ['Web dashboard & CSV export', 'n', 'y', 'y'],
    ['Your own WhatsApp number', 'n', 'n', 'y'],
    ['Custom reports', 'n', 'n', 'y'],
    ['Support', 'WhatsApp', 'WhatsApp', 'Priority'],
  ];
  readonly faqs = [
    {
      q: 'Do I pay for each supervisor or dealer?',
      a: 'No. Plans are priced by the number of sites. Add as many supervisors, dealers and subcontractors as you need.',
    },
    { q: 'Can I start with one site?', a: 'Yes. Most contractors start with one site, see the first week’s numbers, and then add the rest.' },
    {
      q: 'What are the WhatsApp charges?',
      a: 'Meta charges for some business messages, such as reminders sent outside a 24-hour chat window. We’ll explain what to expect for your sites on the call.',
    },
    { q: 'What happens to my data if I stop?', a: 'You can ask for an export of your records, and for your data to be deleted.' },
  ];
  constructor() {
    const seo = inject(Seo);
    seo.set({
      title: 'Pricing – Plans for Builders & Contractors | OCTO',
      description:
        'OCTO plans for 1–2 sites, 3–10 sites and 10+ sites. Unlimited supervisors, dealers and subcontractors on WhatsApp. Get pricing for your sites.',
      path: '/pricing',
      jsonLd: [
        seo.breadcrumbs([
          { name: 'Home', path: '/' },
          { name: 'Pricing', path: '/pricing' },
        ]),
      ],
    });
  }
}

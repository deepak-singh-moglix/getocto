import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Seo } from '../seo';
import { Icon } from '../icons';
import { AlertPreview, DashPreview, HaftaPreview, PhoneMock } from '../previews';
import { Feature } from '../site-data';

@Component({
  selector: 'octo-product',
  imports: [RouterLink, Icon, PhoneMock, DashPreview, AlertPreview, HaftaPreview],
  template: `
    <section class="hero">
      <div class="wrap narrow center">
        <span class="eyebrow">Product tour</span>
        <h1>From a voice note to a checked ledger</h1>
        <p class="lead">What your team sends on WhatsApp, what OCTO checks, and what you see as the owner — step by step.</p>
        <div class="ctas" style="margin-top:24px"><a class="btn btn-lg" routerLink="/contact">Book a demo</a></div>
      </div>
    </section>

    <section style="padding-top:0">
      <div class="wrap">
        <div class="spot">
          <div>
            <span class="eyebrow">1 · On site</span>
            <h2>Your team talks. OCTO writes it down.</h2>
            <p class="lead">
              A supervisor says it the way they’d tell you. OCTO picks out the amount, site, head and who was paid, and keeps their cash balance.
            </p>
            <ul>
              <li><octo-icon name="check" /> Voice notes in Hindi, Hinglish and English</li>
              <li><octo-icon name="check" /> Bills, challans and UPI screenshots read from photos</li>
              <li><octo-icon name="check" /> Questions back when something is missing — “kis site ka hai?”</li>
            </ul>
          </div>
          <octo-phone [messages]="chat1" />
        </div>
        <div class="spot rev">
          <div>
            <span class="eyebrow">2 · Checked</span>
            <h2>Nothing counts until it’s confirmed</h2>
            <p class="lead">
              Dealers confirm deliveries on WhatsApp. Site engineers verify subcontractor work. Anything that looks reused or out of line comes to you first.
            </p>
            <ul>
              <li><octo-icon name="check" /> Dealer khata counts only confirmed deliveries</li>
              <li><octo-icon name="check" /> Reused bills and duplicate UTRs flagged with evidence</li>
              <li><octo-icon name="check" /> Corrections keep the original — nothing is quietly edited</li>
            </ul>
          </div>
          <octo-alert-preview />
        </div>
        <div class="spot">
          <div>
            <span class="eyebrow">3 · In control</span>
            <h2>See every site against its budget</h2>
            <p class="lead">
              The owner dashboard opens from a link on your WhatsApp. Spend by site and head, cash with engineers, dealer dues, photos and alerts.
            </p>
            <ul>
              <li><octo-icon name="check" /> Budget alerts at 80% and 100%</li>
              <li><octo-icon name="check" /> Daily 7 PM summary as a PDF</li>
              <li><octo-icon name="check" /> CSV export for your accountant</li>
            </ul>
          </div>
          <octo-dash-preview />
        </div>
        <div class="spot rev">
          <div>
            <span class="eyebrow">4 · Approve &amp; pay</span>
            <h2>Approvals before money moves</h2>
            <p class="lead">
              Weekly hafta sheets, material indents and subcontractor payouts wait for you. Approve on WhatsApp or the dashboard; supervisors pay only what you
              approved.
            </p>
            <ul>
              <li><octo-icon name="check" /> Hafta from haazri × rate − advances</li>
              <li><octo-icon name="check" /> Indents go to the dealer once approved</li>
              <li><octo-icon name="check" /> Every payment lands in the right site and head</li>
            </ul>
          </div>
          <octo-hafta-preview />
        </div>
        <div class="spot">
          <div>
            <span class="eyebrow">5 · Bill the client</span>
            <h2>RA bills with the proof attached</h2>
            <p class="lead">
              Ask OCTO for a client bill and get a Running Account bill PDF with the period’s work, cost heads, dealer-verified material and dated site photos.
            </p>
            <ul>
              <li><octo-icon name="check" /> Previous, current and cumulative claim</li>
              <li><octo-icon name="check" /> Built from progress your team sent every evening</li>
            </ul>
          </div>
          <octo-phone [messages]="chat2" label="Example: asking OCTO for a client RA bill" />
        </div>
      </div>
    </section>

    <section style="padding-top:0">
      <div class="wrap">
        <div class="cta-band">
          <h2>See it with your own sites</h2>
          <p>We’ll set up one of your sites with you on a 20-minute call.</p>
          <div class="ctas" style="justify-content:center"><a class="btn btn-lg" routerLink="/contact">Book a demo</a></div>
        </div>
      </div>
    </section>
  `,
})
export class ProductPage {
  readonly chat1: Feature['chat'] = [
    { from: 'me', text: '🎤 0:06 · "Jhatikara, Sharma Hardware ko 4200 cement ke diye"' },
    { from: 'octo', text: '✅ Saved ₹4,200 · Material · Jhatikara\nPaid to Sharma Hardware\nRemaining site cash: ₹15,800' },
    { from: 'me', text: '🖼️ UPI screenshot' },
    { from: 'octo', text: '📲 ₹18,400 to Rakesh Traders · UTR 4182…\nKis site ka hai? [Jhatikara] [Sector 57]' },
  ];
  readonly chat2: Feature['chat'] = [
    { from: 'me', text: 'Jhatikara client bill bana de' },
    { from: 'octo', text: '🧾 RA Bill #3 · Jhatikara\nPrevious ₹8,40,000 · This bill ₹2,50,000\n📎 RA-3_Jhatikara.pdf' },
  ];
  constructor() {
    const seo = inject(Seo);
    seo.set({
      title: 'Product Tour – How OCTO Tracks Site Money on WhatsApp | OCTO',
      description:
        'See how OCTO turns WhatsApp voice notes and photos into a checked site ledger: dealer confirmation, fraud alerts, budgets, hafta approvals and RA bills.',
      path: '/product',
      jsonLd: [
        seo.breadcrumbs([
          { name: 'Home', path: '/' },
          { name: 'Product', path: '/product' },
        ]),
      ],
    });
  }
}

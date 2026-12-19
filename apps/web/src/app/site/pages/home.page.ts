import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Seo, SiteConfig } from '../seo';
import { Icon } from '../icons';
import { AlertPreview, DashPreview, HaftaPreview, PhoneMock } from '../previews';
import { BRAND, Feature, FAQS, FEATURES, PERSONAS, SECURITY } from '../site-data';

@Component({
  selector: 'octo-home',
  imports: [RouterLink, Icon, PhoneMock, DashPreview, AlertPreview, HaftaPreview],
  template: `
    <section class="hero">
      <div class="wrap hero-grid">
        <div>
          <a class="kicker" routerLink="/product"><b>New</b> Site budgets and weekly hafta sheets <octo-icon name="arrow" /></a>
          <h1>Control every rupee on site, <em>right from WhatsApp</em></h1>
          <p class="lead">
            Supervisors send voice notes, bill photos and UPI screenshots. OCTO turns them into a checked site ledger — cash with engineers, dealer bills,
            labour, budgets and client bills — and shows you where the money went by 7 PM.
          </p>
          <div class="ctas">
            <a class="btn btn-lg" routerLink="/contact">Book a demo <octo-icon name="arrow" /></a>
            <a class="btn btn-lg btn-ghost" routerLink="/product">Take the product tour</a>
          </div>
          <div class="trust">
            <span><octo-icon name="check" /> No app for site teams</span>
            <span><octo-icon name="mic" /> Hindi &amp; Hinglish voice notes</span>
            <span><octo-icon name="server" /> Hosted in India</span>
          </div>
        </div>
        <div class="stage">
          <octo-dash-preview />
          <octo-phone [messages]="heroChat" />
        </div>
      </div>
    </section>

    <div class="strip">
      <div class="wrap">
        <p>Reads what your team already sends</p>
        <ul>
          @for (s of reads; track s.t) {
            <li><octo-icon [name]="s.i" /> {{ s.t }}</li>
          }
        </ul>
      </div>
    </div>

    <section>
      <div class="wrap">
        <div class="sec-head center">
          <span class="eyebrow">The problem</span>
          <h2>Site money moves fast. Registers don’t.</h2>
          <p class="lead">
            Cash, UPI, dealers and labour are spread across diaries, photos and WhatsApp groups. Month-end becomes guesswork — and leakage hides in the gaps.
          </p>
        </div>
        <div class="grid g4">
          @for (p of problems; track p.t) {
            <div class="card">
              <span class="tile"><octo-icon [name]="p.i" /></span>
              <h3>{{ p.t }}</h3>
              <p class="muted">{{ p.d }}</p>
            </div>
          }
        </div>
      </div>
    </section>

    <section class="alt">
      <div class="wrap">
        <div class="sec-head center">
          <span class="eyebrow">How OCTO works</span>
          <h2>Capture. Check. Control.</h2>
          <p class="lead">Live on your sites in a day. Nobody on site installs anything.</p>
        </div>
        <div class="flow">
          @for (s of flow; track s.t; let i = $index) {
            <div class="card">
              <span class="n">0{{ i + 1 }}</span>
              <span class="tile"><octo-icon [name]="s.i" /></span>
              <h3>{{ s.t }}</h3>
              <p class="muted">{{ s.d }}</p>
              <ul>
                @for (x of s.pts; track x) {
                  <li><octo-icon name="check" /> {{ x }}</li>
                }
              </ul>
            </div>
          }
        </div>
      </div>
    </section>

    <section>
      <div class="wrap">
        <div class="spot">
          <div>
            <span class="eyebrow">Owner dashboard</span>
            <h2>Every site, one view</h2>
            <p class="lead">Spend against budget, cash with each engineer, dealer dues and alerts — on WhatsApp at 7 PM and on the web whenever you want.</p>
            <ul>
              <li><octo-icon name="check" /> Budget alerts at 80% and 100% of each site’s budget</li>
              <li><octo-icon name="check" /> Dealer bills count only what the dealer confirmed</li>
              <li><octo-icon name="check" /> CSV export for your accountant</li>
            </ul>
            <p style="margin-top:22px">
              <a class="more" routerLink="/product">See the product tour <octo-icon name="arrow" /></a>
            </p>
          </div>
          <octo-dash-preview />
        </div>
        <div class="spot rev">
          <div>
            <span class="eyebrow">Fraud shield</span>
            <h2>Catch leakage before you pay for it</h2>
            <p class="lead">The same parchi sent twice, a UPI payment booked again, a rate far above your usual — OCTO flags it to you with the evidence.</p>
            <ul>
              <li><octo-icon name="check" /> Reused photos caught even when cropped or re-shot</li>
              <li><octo-icon name="check" /> Duplicate UTRs never booked twice</li>
              <li><octo-icon name="check" /> Approve or reverse from the alert itself</li>
            </ul>
          </div>
          <octo-alert-preview />
        </div>
        <div class="spot">
          <div>
            <span class="eyebrow">Labour</span>
            <h2>Weekly hafta, worked out and approved</h2>
            <p class="lead">
              Days from the morning haazri photo, times each worker’s rate, minus advances already given. You approve; the supervisor pays in one tap.
            </p>
            <ul>
              <li><octo-icon name="check" /> Your pay day, your week</li>
              <li><octo-icon name="check" /> Over-advances carried to next week</li>
              <li><octo-icon name="check" /> Payment lands in the labour head automatically</li>
            </ul>
          </div>
          <octo-hafta-preview />
        </div>
      </div>
    </section>

    <section class="alt">
      <div class="wrap">
        <div class="sec-head center">
          <span class="eyebrow">Features</span>
          <h2>Everything a site sends, recorded</h2>
          <p class="lead">From the first cash handover to the client’s RA bill.</p>
        </div>
        <div class="grid g4">
          @for (f of features; track f.id) {
            <a class="card" routerLink="/features" [fragment]="f.id">
              <span class="tile"><octo-icon [name]="f.icon" /></span>
              <h3>{{ f.title }}</h3>
              <p class="muted">{{ f.short }}</p>
            </a>
          }
        </div>
      </div>
    </section>

    <section class="dark">
      <div class="wrap">
        <div class="spot" style="padding:0">
          <div>
            <span class="eyebrow">Security &amp; control</span>
            <h2>Built to be trusted with your books</h2>
            <p class="lead">A ledger that never quietly edits an amount, access by role, and your data kept apart from every other company.</p>
            <div class="ctas" style="margin-top:26px">
              <a class="btn btn-ghost" routerLink="/security">Security &amp; data</a>
              <a class="btn btn-ghost" routerLink="/enterprise">OCTO for enterprise</a>
            </div>
          </div>
          <div class="grid g2">
            @for (s of security; track s.title) {
              <div class="card">
                <span class="tile"><octo-icon [name]="s.icon" /></span>
                <h3>{{ s.title }}</h3>
              </div>
            }
          </div>
        </div>
      </div>
    </section>

    <section>
      <div class="wrap">
        <div class="sec-head center">
          <span class="eyebrow">Built for everyone on site</span>
          <h2>One WhatsApp number. Every role.</h2>
        </div>
        <div class="grid g3">
          @for (p of personas; track p.slug; let i = $index) {
            <a class="card" [routerLink]="['/for', p.slug]">
              <span class="tile"><octo-icon [name]="personaIcons[i]" /></span>
              <h3>{{ p.label }}</h3>
              <p class="muted">{{ p.intro }}</p>
              <span class="more">Learn more <octo-icon name="arrow" /></span>
            </a>
          }
        </div>
      </div>
    </section>

    <section class="alt">
      <div class="wrap narrow">
        <div class="sec-head center">
          <span class="eyebrow">Why WhatsApp-first</span>
          <h2>Your team won’t learn another app. They don’t have to.</h2>
        </div>
        <div class="table-scroll">
          <table class="cmp">
            <thead>
              <tr>
                <th></th>
                <th>Typical construction app</th>
                <th>OCTO</th>
              </tr>
            </thead>
            <tbody>
              @for (r of compare; track r[0]) {
                <tr>
                  <td>
                    <b>{{ r[0] }}</b>
                  </td>
                  <td>{{ r[1] }}</td>
                  <td>{{ r[2] }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <section class="faq">
      <div class="wrap narrow">
        <div class="sec-head center"><h2>Questions contractors ask</h2></div>
        @for (f of faqs; track f.q) {
          <details>
            <summary>{{ f.q }}</summary>
            <p>{{ f.a }}</p>
          </details>
        }
        <p class="center" style="margin-top:20px">
          <a class="more" routerLink="/faq">All questions <octo-icon name="arrow" /></a>
        </p>
      </div>
    </section>

    <section style="padding-top:0">
      <div class="wrap">
        <div class="cta-band">
          <h2>See your own sites in OCTO</h2>
          <p>A 20-minute demo with your real sites, team and dealers. We set it up with you, in Hindi or English.</p>
          <div class="ctas" style="justify-content:center">
            <a class="btn btn-lg" routerLink="/contact">Book a demo</a>
            <a class="btn btn-lg btn-wa" [href]="cfg.waLink" [attr.target]="cfg.waIsExternal ? '_blank' : null" rel="noopener">Chat on WhatsApp</a>
          </div>
        </div>
      </div>
    </section>
  `,
})
export class HomePage {
  readonly cfg = inject(SiteConfig);
  readonly features = FEATURES;
  readonly personas = PERSONAS;
  readonly personaIcons = ['building', 'helmet', 'package'];
  readonly security = SECURITY.slice(0, 4);
  readonly faqs = FAQS.slice(0, 5);
  readonly heroChat: Feature['chat'] = [
    { from: 'me', text: '🎤 0:06 · "Jhatikara, Sharma Hardware ko 4200 cement ke diye"' },
    { from: 'octo', text: '✅ Saved ₹4,200 · Material\nRemaining site cash: ₹15,800' },
    { from: 'octo', text: '📦 200 bori cement · Rakesh Traders\n⏳ Dealer confirm ke liye bheja' },
  ];
  readonly reads = [
    { i: 'mic', t: 'Voice notes' },
    { i: 'receipt', t: 'Bill photos' },
    { i: 'phone', t: 'UPI screenshots' },
    { i: 'file', t: 'Delivery challans' },
    { i: 'camera', t: 'Haazri photos' },
    { i: 'progress', t: 'Progress updates' },
  ];
  readonly problems = [
    { i: 'wallet', t: 'Cash with no account', d: 'Imprest given to engineers, but where did it go? Answers come at month end, if at all.' },
    { i: 'package', t: 'Bills that don’t match', d: 'Dealer bills for material that never fully reached the site.' },
    { i: 'repeat', t: 'Same bill, twice', d: 'Reused parchis and duplicate UPI entries slip into the books.' },
    { i: 'hourglass', t: 'Slow client billing', d: 'RA bills wait while someone collects work proof and photos.' },
  ];
  readonly flow = [
    {
      i: 'mic',
      t: 'Capture',
      d: 'Your team keeps using WhatsApp.',
      pts: ['Voice notes in Hindi, Hinglish or English', 'Bill, challan and UPI photos read automatically', 'Morning haazri and evening progress prompts'],
    },
    {
      i: 'shield',
      t: 'Check',
      d: 'Every entry is verified before it counts.',
      pts: ['Dealers confirm deliveries on WhatsApp', 'Engineers verify subcontractor work', 'Reused bills and duplicate UTRs flagged'],
    },
    {
      i: 'chart',
      t: 'Control',
      d: 'You see it, approve it, bill it.',
      pts: ['7 PM summary and live dashboard', 'Budgets, approvals and weekly hafta', 'Client RA bills and CSV export'],
    },
  ];
  readonly compare: [string, string, string][] = [
    ['Setup for supervisors', 'Install an app, create logins, get trained', 'Message a WhatsApp number'],
    ['How entries are made', 'Typed forms', 'Voice notes, bill photos, UPI screenshots'],
    ['Language', 'Mostly English forms', 'Hindi, Hinglish and English'],
    ['Dealers & subcontractors', 'Need their own login, or stay outside', 'Confirm deliveries and work on WhatsApp'],
    ['Owner reporting', 'Open the app and look', 'Summary arrives at 7 PM, ask questions in chat'],
  ];

  constructor() {
    const seo = inject(Seo);
    seo.set({
      title: 'OCTO – Construction Site Expense Tracking on WhatsApp',
      description:
        'Track site cash, UPI, material, labour, budgets and client bills on WhatsApp. Hindi voice notes, dealer confirmation, fraud alerts and a 7 PM owner summary. No app needed.',
      path: '/',
      jsonLd: [
        {
          '@type': 'SoftwareApplication',
          name: BRAND.name,
          applicationCategory: 'BusinessApplication',
          applicationSubCategory: 'Construction management',
          operatingSystem: 'WhatsApp, Web',
          description: BRAND.description,
          inLanguage: ['en-IN', 'hi-IN'],
          audience: { '@type': 'BusinessAudience', audienceType: 'Builders and civil contractors in India' },
          featureList: FEATURES.map((f) => f.title),
        },
      ],
    });
  }
}

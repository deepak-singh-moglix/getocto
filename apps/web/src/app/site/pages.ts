import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Seo, SiteConfig } from './seo';
import { Icon } from './icons';
import { AlertPreview, ChatMock, DashPreview, HaftaPreview, PhoneMock } from './previews';
import { BRAND, ENTERPRISE, Feature, FAQS, FEATURES, PERSONAS, POSTS, SECURITY } from './site-data';

const featureById = (id: string) => FEATURES.find((f) => f.id === id)!;

/** "2026-12-12" → "12 Dec 2026" (fixed format, so the server-built page and the browser agree). */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dateText = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

/* ───────────────────────── Home ───────────────────────── */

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

/* ───────────────────────── Features ───────────────────────── */

@Component({
  selector: 'octo-features',
  imports: [RouterLink, ChatMock, Icon],
  template: `
    <section class="hero">
      <div class="wrap narrow center">
        <h1>Site cash, UPI, material, labour and client bills — on WhatsApp</h1>
        <p class="lead">Eight things OCTO records for you, from a voice note or a photo your team already sends.</p>
      </div>
    </section>
    <section style="padding-top:0">
      <div class="wrap">
        @for (f of features; track f.id) {
          <div class="frow" [id]="f.id">
            <div>
              <span class="eyebrow"><octo-icon [name]="f.icon" /> {{ f.title }}</span>
              <h2>{{ f.short }}</h2>
              <ul>
                @for (p of f.points; track p) {
                  <li><octo-icon name="check" /> {{ p }}</li>
                }
              </ul>
            </div>
            <div class="frow-chat"><octo-chat [messages]="f.chat" /></div>
          </div>
        }
      </div>
    </section>
    <section class="alt">
      <div class="wrap">
        <div class="cta-band">
          <h2>Try it on one site first</h2>
          <p>We’ll set OCTO up with your real site, team and dealers.</p>
          <div class="ctas" style="justify-content:center"><a class="btn btn-lg" routerLink="/contact">Book a free demo</a></div>
        </div>
      </div>
    </section>
  `,
})
export class FeaturesPage {
  readonly features = FEATURES;
  constructor() {
    const seo = inject(Seo);
    seo.set({
      title: 'Features – Site Cash, UPI, Material & RA Bills | OCTO',
      description:
        'Site cash, UPI capture, dealer-confirmed deliveries, dealer khata, haazri and hafta, daily progress, fraud alerts and client RA bills — all on WhatsApp.',
      path: '/features',
      jsonLd: [
        seo.breadcrumbs([
          { name: 'Home', path: '/' },
          { name: 'Features', path: '/features' },
        ]),
      ],
    });
  }
}

/* ───────────────────────── How it works ───────────────────────── */

@Component({
  selector: 'octo-how',
  imports: [RouterLink],
  template: `
    <section class="hero">
      <div class="wrap narrow center">
        <h1>How OCTO works on a construction site</h1>
        <p class="lead">No training sessions, no app downloads. Here is what a normal day looks like.</p>
      </div>
    </section>
    <section style="padding-top:0">
      <div class="wrap narrow">
        <div class="grid steps" style="gap:34px">
          @for (s of steps; track s.t) {
            <div class="step">
              <h2 style="font-size:1.35rem">{{ s.t }}</h2>
              <p class="muted">{{ s.d }}</p>
            </div>
          }
        </div>
      </div>
    </section>
    <section class="alt">
      <div class="wrap narrow">
        <h2 class="center">A day on site with OCTO</h2>
        <div class="table-scroll">
          <table class="cmp">
            <thead>
              <tr>
                <th>Time</th>
                <th>What happens</th>
              </tr>
            </thead>
            <tbody>
              @for (d of day; track d[0]) {
                <tr>
                  <td>
                    <b>{{ d[0] }}</b>
                  </td>
                  <td style="color:inherit;font-weight:400">{{ d[1] }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <p class="center" style="margin-top:30px"><a class="btn btn-lg" routerLink="/contact">Book a free demo</a></p>
      </div>
    </section>
  `,
})
export class HowItWorksPage {
  readonly steps = [
    {
      t: 'Owner adds sites and people',
      d: 'Send OCTO your site names and share your supervisors’, dealers’ and subcontractors’ contacts. Each one gets a WhatsApp welcome note explaining what to send.',
    },
    { t: 'Cash handed over is recorded', d: '“Sunil ko 20000 diye Jhatikara” — the engineer is notified and their site cash balance starts.' },
    {
      t: 'The team sends what they already send',
      d: 'Expenses as voice notes or bill photos, UPI screenshots, challan photos, haazri group photos and evening progress.',
    },
    {
      t: 'OCTO checks and confirms',
      d: 'Dealers confirm deliveries, site engineers verify subcontractor work, and suspicious entries are flagged to the owner.',
    },
    { t: 'Owner gets the picture', d: 'A daily summary at 7 PM, instant answers in chat, client RA bills on request and a web dashboard with CSV export.' },
  ];
  readonly day: [string, string][] = [
    ['9:00 AM', 'OCTO asks each site for the haazri photo. Attendance and location are recorded.'],
    ['All day', 'Spends, UPI payments and deliveries are sent as they happen. Dealers confirm on WhatsApp.'],
    ['6:00 PM', 'Supervisors send the day’s work, labour count and two photos.'],
    ['7:00 PM', 'Untagged UPI payments are listed; the owner gets the day’s summary PDF.'],
    ['Monday', 'Rental reminders: equipment on hire and the rent it has run up.'],
  ];
  constructor() {
    const seo = inject(Seo);
    seo.set({
      title: 'How It Works – Construction Site Ledger on WhatsApp | OCTO',
      description:
        'Set up OCTO in a day: add sites and people, your team keeps using WhatsApp, and you get a 7 PM summary, dealer confirmations and fraud alerts.',
      path: '/how-it-works',
      jsonLd: [
        seo.breadcrumbs([
          { name: 'Home', path: '/' },
          { name: 'How it works', path: '/how-it-works' },
        ]),
        {
          '@type': 'HowTo',
          name: 'How to set up OCTO for a construction site',
          step: this.steps.map((s, i) => ({ '@type': 'HowToStep', position: i + 1, name: s.t, text: s.d })),
        },
      ],
    });
  }
}

/* ───────────────────────── Persona landing pages ───────────────────────── */

@Component({
  selector: 'octo-persona',
  imports: [RouterLink, Icon],
  template: `
    @if (p(); as p) {
      <section class="hero">
        <div class="wrap narrow center">
          <span class="eyebrow">{{ p.title }}</span>
          <h1>{{ p.h1 }}</h1>
          <p class="lead">{{ p.intro }}</p>
          <div class="ctas"><a class="btn btn-lg" routerLink="/contact">Book a free demo</a></div>
        </div>
      </section>
      <section class="alt">
        <div class="wrap">
          <div class="grid g2" style="align-items:start">
            <div>
              <h2>Sounds familiar?</h2>
              <ul class="prose">
                @for (x of p.pains; track x) {
                  <li>{{ x }}</li>
                }
              </ul>
            </div>
            <div class="grid" style="gap:14px">
              @for (g of p.gains; track g.title) {
                <div class="card">
                  <h3>{{ g.title }}</h3>
                  <p class="muted">{{ g.text }}</p>
                </div>
              }
            </div>
          </div>
        </div>
      </section>
      <section>
        <div class="wrap">
          <h2 class="center sec-head">Features you’ll use most</h2>
          <div class="grid g3">
            @for (f of feats(); track f.id) {
              <a class="card" routerLink="/features" [fragment]="f.id">
                <span class="tile"><octo-icon [name]="f.icon" /></span>
                <h3>{{ f.title }}</h3>
                <p class="muted">{{ f.short }}</p>
              </a>
            }
          </div>
          <p class="center" style="margin-top:28px">
            @for (o of others(); track o.slug) {
              <a class="more" [routerLink]="['/for', o.slug]" style="margin:6px 12px">{{ o.title }} <octo-icon name="arrow" /></a>
            }
          </p>
        </div>
      </section>
    }
  `,
})
export class PersonaPage implements OnInit {
  readonly persona = input<string>();
  private readonly seo = inject(Seo);
  readonly p = computed(() => PERSONAS.find((x) => x.slug === this.persona()) ?? null);
  readonly feats = computed(() => (this.p()?.features ?? []).map(featureById));
  readonly others = computed(() => PERSONAS.filter((x) => x.slug !== this.persona()));

  ngOnInit() {
    const p = this.p();
    if (!p) return;
    this.seo.set({
      title: p.metaTitle,
      description: p.metaDescription,
      path: `/for/${p.slug}`,
      jsonLd: [
        this.seo.breadcrumbs([
          { name: 'Home', path: '/' },
          { name: p.title, path: `/for/${p.slug}` },
        ]),
      ],
    });
  }
}

/* ───────────────────────── Pricing ───────────────────────── */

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

/* ───────────────────────── Product tour ───────────────────────── */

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

/* ───────────────────────── Security ───────────────────────── */

@Component({
  selector: 'octo-security',
  imports: [RouterLink, Icon],
  template: `
    <section class="hero">
      <div class="wrap narrow center">
        <span class="eyebrow">Security &amp; data</span>
        <h1>Your books, kept safe and kept honest</h1>
        <p class="lead">OCTO holds your company’s money records. Here is how we protect them, and who can see what.</p>
      </div>
    </section>
    <section style="padding-top:0">
      <div class="wrap">
        <div class="grid g2">
          @for (s of points; track s.title) {
            <div class="card">
              <span class="tile"><octo-icon [name]="s.icon" /></span>
              <h3>{{ s.title }}</h3>
              <p class="muted">{{ s.text }}</p>
            </div>
          }
        </div>
      </div>
    </section>
    <section class="alt">
      <div class="wrap narrow">
        <div class="sec-head center"><h2>Who sees what</h2></div>
        <div class="table-scroll stack">
          <table class="cmp plain">
            <thead>
              <tr>
                <th>Role</th>
                <th>Can see</th>
                <th>Can do</th>
              </tr>
            </thead>
            <tbody>
              @for (r of roles; track r[0]) {
                <tr>
                  <td>
                    <b>{{ r[0] }}</b>
                  </td>
                  <td data-label="Can see">{{ r[1] }}</td>
                  <td data-label="Can do">{{ r[2] }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <p class="note" style="margin-top:24px">
          <b>Certifications.</b> OCTO does not hold SOC 2 or ISO 27001 certification yet. If your company needs a security questionnaire answered or a data
          processing agreement, <a routerLink="/contact">ask us</a> and we’ll work through it with you.
        </p>
      </div>
    </section>
    <section>
      <div class="wrap narrow center">
        <h2>Questions about your data?</h2>
        <p class="lead">Read our <a routerLink="/privacy">privacy policy</a>, or talk to us about your company’s requirements.</p>
        <div class="ctas" style="margin-top:20px"><a class="btn btn-lg" routerLink="/contact">Contact us</a></div>
      </div>
    </section>
  `,
})
export class SecurityPage {
  readonly points = SECURITY;
  readonly roles: [string, string, string][] = [
    ['Owner', 'Every site, all money, alerts, reports', 'Give cash, approve, pay, reverse entries'],
    ['Supervisor', 'Their own sites and cash balance', 'Log spends, deliveries, haazri and progress'],
    ['Dealer', 'Their own deliveries and khata', 'Confirm or dispute deliveries'],
    ['Subcontractor', 'Their own work, payments and advances', 'Send work updates and payment requests'],
  ];
  constructor() {
    const seo = inject(Seo);
    seo.set({
      title: 'Security & Data – How OCTO Protects Your Site Records | OCTO',
      description:
        'How OCTO protects construction site records: company data kept apart, access by role, a ledger that never edits amounts, fraud checks and hosting in India.',
      path: '/security',
      jsonLd: [
        seo.breadcrumbs([
          { name: 'Home', path: '/' },
          { name: 'Security', path: '/security' },
        ]),
      ],
    });
  }
}

/* ───────────────────────── Enterprise ───────────────────────── */

@Component({
  selector: 'octo-enterprise',
  imports: [RouterLink, Icon, DashPreview],
  template: `
    <section class="hero">
      <div class="wrap hero-grid">
        <div>
          <span class="eyebrow">OCTO for enterprise</span>
          <h1>Control across every site, without slowing the site down</h1>
          <p class="lead">
            For contractors running ten or more sites: budgets, approvals and a full record of changes — while supervisors keep working on WhatsApp.
          </p>
          <div class="ctas" style="margin-top:24px">
            <a class="btn btn-lg" routerLink="/contact">Talk to sales</a>
            <a class="btn btn-lg btn-ghost" routerLink="/security">Security &amp; data</a>
          </div>
        </div>
        <octo-dash-preview />
      </div>
    </section>
    <section class="alt">
      <div class="wrap">
        <div class="sec-head center">
          <h2>What larger contractors get</h2>
          <p class="lead">Everything in Growth, set up around how your company already works.</p>
        </div>
        <div class="grid g4">
          @for (p of points; track p.title) {
            <div class="card">
              <span class="tile"><octo-icon [name]="p.icon" /></span>
              <h3>{{ p.title }}</h3>
              <p class="muted">{{ p.text }}</p>
            </div>
          }
        </div>
      </div>
    </section>
    <section>
      <div class="wrap narrow">
        <div class="sec-head center"><h2>How we roll out</h2></div>
        <div class="grid steps" style="gap:34px">
          @for (s of rollout; track s.t) {
            <div class="step">
              <h3 style="font-size:1.2rem">{{ s.t }}</h3>
              <p class="muted">{{ s.d }}</p>
            </div>
          }
        </div>
      </div>
    </section>
    <section style="padding-top:0">
      <div class="wrap">
        <div class="cta-band">
          <h2>Start with one site, then roll out</h2>
          <p>Tell us how many sites you run and how approvals work today. We’ll plan the rollout with you.</p>
          <div class="ctas" style="justify-content:center"><a class="btn btn-lg" routerLink="/contact">Talk to sales</a></div>
        </div>
      </div>
    </section>
  `,
})
export class EnterprisePage {
  readonly points = ENTERPRISE;
  readonly rollout = [
    { t: 'One site first', d: 'We set up one site with its supervisors and dealers, and you see a week of real numbers.' },
    { t: 'Your rules', d: 'Budgets per site, who approves what, your pay day and the reports your accounts team needs.' },
    { t: 'Every site', d: 'We add the remaining sites, train supervisors on a call in Hindi or English, and check in after launch.' },
  ];
  constructor() {
    const seo = inject(Seo);
    seo.set({
      title: 'OCTO for Enterprise – Multi-site Control for Contractors | OCTO',
      description:
        'For contractors with 10+ sites: site budgets, approvals before payment, role-based access, a full record of changes, exports and your own WhatsApp number.',
      path: '/enterprise',
      jsonLd: [
        seo.breadcrumbs([
          { name: 'Home', path: '/' },
          { name: 'Enterprise', path: '/enterprise' },
        ]),
      ],
    });
  }
}

/* ───────────────────────── FAQ ───────────────────────── */

@Component({
  selector: 'octo-faq',
  imports: [RouterLink],
  template: `
    <section class="hero">
      <div class="wrap narrow center">
        <h1>Frequently asked questions</h1>
        <p class="lead">About using OCTO on your construction sites.</p>
      </div>
    </section>
    <section class="faq" style="padding-top:0">
      <div class="wrap narrow">
        @for (f of faqs; track f.q) {
          <details>
            <summary>{{ f.q }}</summary>
            <p>{{ f.a }}</p>
          </details>
        }
        <p class="center" style="margin-top:28px">Still have a question? <a class="more" routerLink="/contact">Ask us →</a></p>
      </div>
    </section>
  `,
})
export class FaqPage {
  readonly faqs = FAQS;
  constructor() {
    const seo = inject(Seo);
    seo.set({
      title: 'FAQ – OCTO Construction Site Ledger on WhatsApp',
      description:
        'Answers about OCTO: no app install, Hindi voice notes, duplicate bill detection, dealer confirmation, dashboards, labour attendance and RA bills.',
      path: '/faq',
      jsonLd: [
        seo.breadcrumbs([
          { name: 'Home', path: '/' },
          { name: 'FAQ', path: '/faq' },
        ]),
        { '@type': 'FAQPage', mainEntity: FAQS.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) },
      ],
    });
  }
}

/* ───────────────────────── About ───────────────────────── */

@Component({
  selector: 'octo-about',
  imports: [RouterLink],
  template: `
    <section class="hero">
      <div class="wrap narrow">
        <h1>We build for the people who build India</h1>
        <div class="prose">
          <p>
            Indian construction runs on WhatsApp. Owners, engineers, dealers and labour contractors already share bills, photos and voice notes there all day.
            What is missing is a reliable record of it.
          </p>
          <p>
            OCTO turns that everyday WhatsApp traffic into a clean site ledger: cash with each engineer, every payment, every delivery confirmed by the dealer,
            labour and progress — without asking anyone on site to learn a new app.
          </p>
          <h2>What we believe</h2>
          <ul>
            <li><b>Meet people where they are.</b> If a supervisor has to change how they work, the data stops coming.</li>
            <li><b>Speak the site’s language.</b> Hindi and Hinglish voice notes are first-class, not an afterthought.</li>
            <li><b>Trust, but verify.</b> Dealers confirm deliveries, engineers verify work, and reused bills are flagged.</li>
            <li><b>Answers over reports.</b> An owner should be able to ask “Rakesh ka kitna baaki?” and get the answer.</li>
          </ul>
        </div>
        <div class="ctas" style="margin-top:26px">
          <a class="btn btn-lg" routerLink="/contact">Talk to us</a><a class="btn btn-lg btn-ghost" routerLink="/features">See features</a>
        </div>
      </div>
    </section>
  `,
})
export class AboutPage {
  constructor() {
    const seo = inject(Seo);
    seo.set({
      title: 'About OCTO – WhatsApp-first Site Ledger for Indian Construction',
      description: 'OCTO turns everyday WhatsApp messages on construction sites into a reliable ledger of cash, payments, material, labour and progress.',
      path: '/about',
      jsonLd: [
        seo.breadcrumbs([
          { name: 'Home', path: '/' },
          { name: 'About', path: '/about' },
        ]),
      ],
    });
  }
}

/* ───────────────────────── Contact / demo ───────────────────────── */

@Component({
  selector: 'octo-contact',
  imports: [RouterLink, FormsModule],
  template: `
    <section class="hero">
      <div class="wrap">
        <div class="grid g2" style="align-items:start;gap:48px">
          <div>
            <h1>Book a free demo</h1>
            <p class="lead">Tell us about your sites. We’ll call you back, show OCTO on your own data and help you start with one site.</p>
            <ul class="prose">
              <li>20 minutes, on a call or video</li>
              <li>Set up with your real sites and team</li>
              <li>Hindi or English — your choice</li>
            </ul>
            @if (cfg.waIsExternal) {
              <p style="margin-top:20px"><a class="btn btn-wa btn-lg" [href]="cfg.waLink" target="_blank" rel="noopener">Or chat on WhatsApp</a></p>
            }
          </div>
          <div class="card">
            @if (done()) {
              <div class="ok" role="status">
                <b>Thank you, {{ name || 'ji' }}!</b><br />We’ve got your details and will reach you on WhatsApp or a call shortly.
              </div>
            } @else {
              <form class="form" (ngSubmit)="submit()" #f="ngForm">
                <div class="row">
                  <label>Your name<input name="name" [(ngModel)]="name" required autocomplete="name" /></label>
                  <label
                    >Mobile (WhatsApp)<input name="phone" [(ngModel)]="phone" required inputmode="numeric" autocomplete="tel" placeholder="98765 43210"
                  /></label>
                </div>
                <div class="row">
                  <label>Company<input name="company" [(ngModel)]="company" autocomplete="organization" /></label>
                  <label>City<input name="city" [(ngModel)]="city" autocomplete="address-level2" /></label>
                </div>
                <div class="row">
                  <label
                    >Number of sites
                    <select name="sites" [(ngModel)]="sites">
                      <option value="">Select</option>
                      <option>1–2</option>
                      <option>3–5</option>
                      <option>6–10</option>
                      <option>10+</option>
                    </select>
                  </label>
                  <label
                    >You are
                    <select name="role" [(ngModel)]="role">
                      <option value="">Select</option>
                      <option>Builder / Owner</option>
                      <option>Contractor</option>
                      <option>Site engineer</option>
                      <option>Subcontractor</option>
                      <option>Material dealer</option>
                      <option>Other</option>
                    </select>
                  </label>
                </div>
                <label>Anything we should know? (optional)<textarea name="message" [(ngModel)]="message"></textarea></label>
                <label class="hp" aria-hidden="true">Website<input name="website" [(ngModel)]="website" tabindex="-1" autocomplete="off" /></label>
                @if (error()) {
                  <p class="err" role="alert">{{ error() }}</p>
                }
                <button class="btn btn-lg" [disabled]="busy()">{{ busy() ? 'Sending…' : 'Request my demo' }}</button>
                <p class="muted" style="font-size:.85rem;margin:0">
                  By submitting, you agree to be contacted on WhatsApp or phone. See our <a routerLink="/privacy">privacy policy</a>.
                </p>
              </form>
            }
          </div>
        </div>
      </div>
    </section>
  `,
})
export class ContactPage {
  readonly cfg = inject(SiteConfig);
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  readonly busy = signal(false);
  readonly done = signal(false);
  readonly error = signal('');
  name = '';
  phone = '';
  company = '';
  city = '';
  sites = '';
  role = '';
  message = '';
  website = '';

  constructor() {
    const seo = inject(Seo);
    seo.set({
      title: 'Book a Free Demo – OCTO Site Ledger on WhatsApp',
      description: 'Book a free 20-minute demo of OCTO with your own construction sites. Track site cash, UPI, material and labour on WhatsApp.',
      path: '/contact',
      jsonLd: [
        seo.breadcrumbs([
          { name: 'Home', path: '/' },
          { name: 'Contact', path: '/contact' },
        ]),
      ],
    });
  }

  async submit() {
    // A second click before the button re-renders as disabled must not send a second lead.
    if (this.busy()) return;
    const digits = this.phone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
    if (!this.name.trim()) return this.error.set('Please enter your name.');
    if (!/^[6-9]\d{9}$/.test(digits)) return this.error.set('Please enter a valid 10-digit mobile number.');
    this.error.set('');
    this.busy.set(true);
    try {
      const q = this.route.snapshot.queryParamMap;
      await firstValueFrom(
        this.http.post('/api/leads', {
          name: this.name,
          phone: digits,
          company: this.company,
          city: this.city,
          sites: this.sites,
          role: this.role,
          message: this.message,
          website: this.website,
          source: typeof document !== 'undefined' ? document.referrer || null : null,
          utm: Object.fromEntries(['utm_source', 'utm_medium', 'utm_campaign'].map((k) => [k, q.get(k)]).filter(([, v]) => v)),
        }),
      );
      this.done.set(true);
    } catch (e: any) {
      this.error.set(e?.status === 429 ? 'Too many requests — please try again in a while.' : 'Could not send. Please try again, or message us on WhatsApp.');
    } finally {
      this.busy.set(false);
    }
  }
}

/* ───────────────────────── Legal ───────────────────────── */

@Component({
  selector: 'octo-legal',
  imports: [RouterLink],
  template: `
    <section>
      <div class="wrap narrow prose">
        <nav class="crumbs" aria-label="Breadcrumb">
          <a routerLink="/">Home</a><span aria-hidden="true">/</span><span aria-current="page">{{ doc().title }}</span>
        </nav>
        <h1>{{ doc().title }}</h1>
        <p class="meta-line">Last updated: {{ doc().updated }}</p>
        @for (s of doc().sections; track s.h) {
          <h2>{{ s.h }}</h2>
          @for (p of s.p; track p) {
            <p>{{ p }}</p>
          }
        }
        <p>Questions? <a routerLink="/contact">Contact us</a>.</p>
      </div>
    </section>
  `,
})
export class LegalPage implements OnInit {
  readonly kind = input<'privacy' | 'terms'>('privacy');
  private readonly seo = inject(Seo);
  readonly doc = computed(() => LEGAL[this.kind()]);
  ngOnInit() {
    const d = this.doc();
    this.seo.set({ title: `${d.title} | OCTO`, description: d.description, path: `/${this.kind()}` });
  }
}

const LEGAL = {
  privacy: {
    title: 'Privacy Policy',
    updated: '12 December 2026',
    description: 'How OCTO collects, uses and protects information sent on WhatsApp and through this website.',
    sections: [
      {
        h: 'Who we are',
        p: [
          'OCTO is a WhatsApp-based bookkeeping assistant for construction contractors. Site owners, site engineers, material dealers and subcontractors message OCTO to record site expenses, cash advances, UPI payments, material deliveries, attendance and work progress.',
        ],
      },
      {
        h: 'Information we collect',
        p: [
          'WhatsApp details: your phone number, WhatsApp profile name and the messages you send to OCTO (text, voice notes, photos and documents).',
          'Business records you send: amounts, payees, UPI transaction references, bills, delivery challans, site names, labour counts, attendance photos and progress notes.',
          'Directory information: names and phone numbers of supervisors, dealers and subcontractors that a company owner adds.',
          'Website enquiries: the details you enter in our demo form (name, mobile number, company, city, number of sites, role and message).',
        ],
      },
      {
        h: 'How we use it',
        p: [
          'To understand your messages and record them in your company’s site ledger; to reply, ask follow-up questions and send scheduled reminders and summaries; to detect duplicate bills, reused payment references and unusual rates and alert the company owner privately; and to respond to demo requests.',
          'Messages and photos may be processed by AI service providers solely to interpret them. We do not use your data for advertising and we do not sell it.',
        ],
      },
      {
        h: 'Who can see your data',
        p: [
          'Records belong to the company you work with. The company owner can see the ledger, payments, deliveries and alerts for their company. Supervisors see their own sites and balances. Dealers and subcontractors see only their own deliveries, work and statements.',
          'Messages are delivered through Meta’s WhatsApp Business Platform, which is subject to Meta’s own terms and privacy policy.',
        ],
      },
      {
        h: 'Cookies and storage',
        p: [
          'The public website does not use advertising or tracking cookies. Signed-in areas (dashboard and console) keep a login token in your browser’s local storage to keep you signed in.',
        ],
      },
      {
        h: 'Storage and retention',
        p: [
          'Data is stored in secured cloud databases. Financial records are kept while the company uses OCTO and as long as needed for accounting purposes, unless deletion is requested.',
        ],
      },
      {
        h: 'Your choices',
        p: [
          'You can stop using OCTO at any time by not messaging it. To access, correct or delete your data, contact us through the contact page or on WhatsApp.',
        ],
      },
    ],
  },
  terms: {
    title: 'Terms of Service',
    updated: '12 December 2026',
    description: 'The terms for using OCTO, the WhatsApp-first site ledger for construction businesses.',
    sections: [
      {
        h: 'The service',
        p: [
          'OCTO helps construction businesses record site expenses, payments, material deliveries, labour and progress from WhatsApp messages, and produces summaries, statements and bills from those records.',
        ],
      },
      {
        h: 'Your account and your team',
        p: [
          'The company owner decides who is added to OCTO and is responsible for having the consent of the people they add. Each user is responsible for the accuracy of what they send.',
        ],
      },
      {
        h: 'Records and reports',
        p: [
          'OCTO interprets messages automatically and may occasionally misread them. Entries can be corrected or undone. Summaries, RA bills and statements are aids for your business; please review them before relying on them for payments, tax or contractual purposes.',
        ],
      },
      { h: 'Acceptable use', p: ['Do not use OCTO to send unlawful content, to impersonate others, or to attempt to access another company’s data.'] },
      {
        h: 'Third-party services',
        p: ['OCTO relies on Meta’s WhatsApp Business Platform, cloud hosting and AI service providers. Their availability and terms also apply.'],
      },
      { h: 'Changes', p: ['We may update these terms as the service evolves. The date at the top shows the latest version.'] },
    ],
  },
} as const;

/* ───────────────────────── Blog ───────────────────────── */

@Component({
  selector: 'octo-blog',
  imports: [RouterLink],
  template: `
    <section class="hero">
      <div class="wrap narrow center">
        <h1>The OCTO blog</h1>
        <p class="lead">Practical guides on site accounts, billing and running construction projects in India.</p>
      </div>
    </section>
    <section style="padding-top:0">
      <div class="wrap">
        <div class="grid g2">
          @for (p of posts; track p.slug) {
            <a class="card" [routerLink]="['/blog', p.slug]">
              <p class="meta-line">{{ dateText(p.date) }} · {{ p.readMins }} min read</p>
              <h2 style="font-size:1.3rem">{{ p.title }}</h2>
              <p class="muted">{{ p.description }}</p>
              <span class="more">Read →</span>
            </a>
          }
        </div>
      </div>
    </section>
  `,
})
export class BlogIndexPage {
  readonly posts = POSTS;
  readonly dateText = dateText;
  constructor() {
    const seo = inject(Seo);
    seo.set({
      title: 'Blog – Construction Site Accounts, Billing & Operations | OCTO',
      description: 'Guides for Indian builders and contractors on tracking site expenses, RA bills, dealer accounts and labour.',
      path: '/blog',
      jsonLd: [
        seo.breadcrumbs([
          { name: 'Home', path: '/' },
          { name: 'Blog', path: '/blog' },
        ]),
        { '@type': 'Blog', name: 'The OCTO blog', blogPost: POSTS.map((p) => ({ '@type': 'BlogPosting', headline: p.title, datePublished: p.date })) },
      ],
    });
  }
}

@Component({
  selector: 'octo-post',
  imports: [RouterLink],
  template: `
    @if (post(); as p) {
      <article>
        <section>
          <div class="wrap narrow">
            <nav class="crumbs" aria-label="Breadcrumb"><a routerLink="/">Home</a><span aria-hidden="true">/</span><a routerLink="/blog">Blog</a></nav>
            <h1 style="font-size:clamp(1.8rem,4vw,2.7rem)">{{ p.title }}</h1>
            <p class="meta-line">
              By the OCTO team · <time [attr.datetime]="p.date">{{ dateText(p.date) }}</time> · {{ p.readMins }} min read
            </p>
            <div class="tags">
              @for (t of p.tags; track t) {
                <span class="tag">{{ t }}</span>
              }
            </div>
            <div class="prose" style="margin-top:26px">
              <p>
                <b>{{ p.description }}</b>
              </p>
              @for (s of p.sections; track s.h) {
                <h2>{{ s.h }}</h2>
                @for (x of s.p; track x) {
                  <p>{{ x }}</p>
                }
                @if (s.list) {
                  <ul>
                    @for (li of s.list; track li) {
                      <li>{{ li }}</li>
                    }
                  </ul>
                }
              }
            </div>
            <div class="cta-band" style="margin-top:40px">
              <h2 style="font-size:1.5rem">Run your site accounts on WhatsApp</h2>
              <p>OCTO records site cash, payments, material and progress from voice notes and photos.</p>
              <div class="ctas" style="justify-content:center"><a class="btn" routerLink="/contact">Book a free demo</a></div>
            </div>
            @if (next(); as n) {
              <p style="margin-top:30px">
                Next: <a class="more" [routerLink]="['/blog', n.slug]">{{ n.title }}</a>
              </p>
            }
          </div>
        </section>
      </article>
    }
  `,
})
export class BlogPostPage implements OnInit {
  readonly slug = input<string>();
  readonly dateText = dateText;
  private readonly seo = inject(Seo);
  readonly post = computed(() => POSTS.find((p) => p.slug === this.slug()) ?? null);
  readonly next = computed(() => POSTS.find((p) => p.slug !== this.slug()) ?? null);

  ngOnInit() {
    const p = this.post();
    if (!p) return;
    const path = `/blog/${p.slug}`;
    this.seo.set({
      title: p.metaTitle,
      description: p.description,
      path,
      type: 'article',
      published: p.date,
      jsonLd: [
        this.seo.breadcrumbs([
          { name: 'Home', path: '/' },
          { name: 'Blog', path: '/blog' },
          { name: p.title, path },
        ]),
        {
          '@type': 'BlogPosting',
          headline: p.title,
          description: p.description,
          datePublished: p.date,
          dateModified: p.date,
          inLanguage: 'en-IN',
          keywords: p.tags.join(', '),
          author: { '@type': 'Organization', name: 'OCTO' },
          publisher: { '@type': 'Organization', name: 'OCTO' },
          mainEntityOfPage: this.seo.url(path),
          image: this.seo.url('/og.png'),
        },
      ],
    });
  }
}

/* ───────────────────────── 404 ───────────────────────── */

@Component({
  selector: 'octo-not-found',
  imports: [RouterLink],
  template: `
    <section class="hero">
      <div class="wrap narrow center">
        <span class="eyebrow">404</span>
        <h1>This page isn’t on site</h1>
        <p class="lead">The page you’re looking for doesn’t exist or has moved.</p>
        <div class="ctas"><a class="btn btn-lg" routerLink="/">Go home</a><a class="btn btn-lg btn-ghost" routerLink="/features">See features</a></div>
      </div>
    </section>
  `,
})
export class NotFoundPage {
  constructor() {
    inject(Seo).set({ title: 'Page not found | OCTO', description: 'This page does not exist.', path: '/404', noindex: true });
  }
}

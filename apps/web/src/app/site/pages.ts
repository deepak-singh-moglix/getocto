import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Seo, SiteConfig } from './seo';
import { BRAND, Feature, FAQS, FEATURES, PERSONAS, POSTS } from './site-data';

const featureById = (id: string) => FEATURES.find((f) => f.id === id)!;

/** WhatsApp-style bubbles used across pages. */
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

/* ───────────────────────── Home ───────────────────────── */

@Component({
  selector: 'octo-home',
  imports: [RouterLink, ChatMock],
  template: `
    <section class="hero">
      <div class="wrap hero-grid">
        <div>
          <span class="eyebrow">WhatsApp-first site ledger</span>
          <h1>Construction site ka hisaab, <em>WhatsApp par</em></h1>
          <p class="lead">
            Your supervisors send voice notes, bill photos and UPI screenshots on WhatsApp. OCTO records site cash, payments, material,
            labour and progress — and sends you the day’s summary by 7 PM.
          </p>
          <ul class="ticks">
            <li>No app to install — for engineers, dealers or subcontractors</li>
            <li>Hindi, Hinglish and English voice notes understood</li>
            <li>Dealer-confirmed deliveries and fraud alerts built in</li>
          </ul>
          <div class="ctas">
            <a class="btn btn-lg" routerLink="/contact">Book a free demo</a>
            <a class="btn btn-lg btn-ghost" [href]="cfg.waLink" [attr.target]="cfg.waIsExternal ? '_blank' : null" rel="noopener">Chat on WhatsApp</a>
          </div>
        </div>
        <div class="phone" aria-label="Example OCTO chat on WhatsApp">
          <div class="phone-top"><span class="av">OC</span><div>OCTO<small>Site ledger · online</small></div></div>
          <div class="chat">
            <octo-chat [messages]="heroChat" />
          </div>
        </div>
      </div>
    </section>

    <div class="strip">
      <div class="wrap">
        <ul>
          <li>💰 Site cash</li>
          <li>📲 UPI payments</li>
          <li>📦 Material</li>
          <li>📒 Dealer khata</li>
          <li>👷 Haazri & hafta</li>
          <li>🏗️ Daily progress</li>
          <li>🧾 RA bills</li>
        </ul>
      </div>
    </div>

    <section>
      <div class="wrap">
        <div class="sec-head center">
          <span class="eyebrow">The problem</span>
          <h2>Site money moves fast. Registers don’t.</h2>
          <p class="lead">Cash, UPI, dealers and labour — spread across diaries, photos and WhatsApp groups. Month-end becomes guesswork.</p>
        </div>
        <div class="grid g4">
          @for (p of problems; track p.t) {
            <div class="card">
              <span class="ic">{{ p.i }}</span>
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
          <span class="eyebrow">How it works</span>
          <h2>Live on your sites in a day</h2>
        </div>
        <div class="grid g3 steps">
          <div class="step">
            <h3>Add your sites and team</h3>
            <p class="muted">Share supervisor and dealer contacts with OCTO. They get a WhatsApp welcome note — nothing to download.</p>
          </div>
          <div class="step">
            <h3>Your team keeps using WhatsApp</h3>
            <p class="muted">Voice notes, bill photos, challans and UPI screenshots go to OCTO and become clean entries with site and head.</p>
          </div>
          <div class="step">
            <h3>You get answers, not registers</h3>
            <p class="muted">A 7 PM summary, instant answers like “Rakesh ka kitna baaki?”, alerts and a web dashboard.</p>
          </div>
        </div>
        <p class="center" style="margin-top:28px"><a class="more" routerLink="/how-it-works">See the full setup →</a></p>
      </div>
    </section>

    <section>
      <div class="wrap">
        <div class="sec-head center">
          <span class="eyebrow">Features</span>
          <h2>Everything a site sends, recorded</h2>
          <p class="lead">From the first cash handover to the client’s RA bill.</p>
        </div>
        <div class="grid g4">
          @for (f of features; track f.id) {
            <a class="card" routerLink="/features" [fragment]="f.id">
              <span class="ic">{{ f.icon }}</span>
              <h3>{{ f.title }}</h3>
              <p class="muted">{{ f.short }}</p>
            </a>
          }
        </div>
      </div>
    </section>

    <section class="mint">
      <div class="wrap">
        <div class="sec-head center">
          <span class="eyebrow">Built for everyone on site</span>
          <h2>One WhatsApp number. Every role.</h2>
        </div>
        <div class="grid g3">
          @for (p of personas; track p.slug) {
            <a class="card" [routerLink]="['/for', p.slug]">
              <h3>{{ p.label }}</h3>
              <p class="muted">{{ p.intro }}</p>
              <span class="more">Learn more →</span>
            </a>
          }
        </div>
      </div>
    </section>

    <section>
      <div class="wrap narrow">
        <div class="sec-head center">
          <span class="eyebrow">Why WhatsApp-first</span>
          <h2>Your team won’t learn another app. They don’t have to.</h2>
        </div>
        <div class="table-scroll">
          <table class="cmp">
            <thead><tr><th></th><th>Typical construction app</th><th>OCTO</th></tr></thead>
            <tbody>
              @for (r of compare; track r[0]) {
                <tr><td><b>{{ r[0] }}</b></td><td>{{ r[1] }}</td><td>{{ r[2] }}</td></tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <section class="alt faq">
      <div class="wrap narrow">
        <div class="sec-head center"><h2>Questions contractors ask</h2></div>
        @for (f of faqs; track f.q) {
          <details><summary>{{ f.q }}</summary><p>{{ f.a }}</p></details>
        }
        <p class="center"><a class="more" routerLink="/faq">All questions →</a></p>
      </div>
    </section>

    <section>
      <div class="wrap">
        <div class="cta-band">
          <h2>See your own site’s hisaab on WhatsApp</h2>
          <p>A 20-minute demo with your real sites. We set it up with you.</p>
          <div class="ctas" style="justify-content:center">
            <a class="btn btn-lg" routerLink="/contact">Book a free demo</a>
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
  readonly faqs = FAQS.slice(0, 5);
  readonly heroChat: Feature['chat'] = [
    { from: 'me', text: '🎤 0:06 · "Jhatikara, Sharma Hardware ko 4200 cement ke diye"' },
    { from: 'octo', text: '✅ Saved ₹4,200 · Material · Jhatikara\nPaid to Sharma Hardware\nRemaining site cash: ₹15,800' },
    { from: 'me', text: '🖼️ Challan · 200 bori cement Rakesh Traders' },
    { from: 'octo', text: '📦 200 bori Cement · Rakesh Traders\n⏳ Dealer confirm ke liye bheja' },
    { from: 'octo', text: '📊 Aaj ka kharcha ₹42,300 · 3 sites\nPDF summary attached 📎' },
  ];
  readonly problems = [
    { i: '💸', t: 'Cash with no account', d: 'Imprest given to engineers, but where did it go? Answers come at month end, if at all.' },
    { i: '📦', t: 'Bills that don’t match', d: 'Dealer bills for material that never fully reached the site.' },
    { i: '🔁', t: 'Same bill, twice', d: 'Reused parchis and duplicate UPI entries slip into the books.' },
    { i: '⏳', t: 'Slow client billing', d: 'RA bills wait while someone collects work proof and photos.' },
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
        'Track site cash, UPI, material, labour and progress on WhatsApp. Hindi voice notes, dealer confirmation, fraud alerts and a 7 PM owner summary. No app needed.',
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
  imports: [RouterLink, ChatMock],
  template: `
    <section class="hero">
      <div class="wrap narrow center">
        <nav class="crumbs" aria-label="Breadcrumb"><a routerLink="/">Home</a> › Features</nav>
        <h1>Site cash, UPI, material, labour and client bills — on WhatsApp</h1>
        <p class="lead">Eight things OCTO records for you, from a voice note or a photo your team already sends.</p>
      </div>
    </section>
    <section style="padding-top:0">
      <div class="wrap">
        @for (f of features; track f.id) {
          <div class="frow" [id]="f.id">
            <div>
              <span class="eyebrow">{{ f.icon }} {{ f.title }}</span>
              <h2>{{ f.short }}</h2>
              <ul>
                @for (p of f.points; track p) {
                  <li>{{ p }}</li>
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
      jsonLd: [seo.breadcrumbs([{ name: 'Home', path: '/' }, { name: 'Features', path: '/features' }])],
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
        <nav class="crumbs" aria-label="Breadcrumb"><a routerLink="/">Home</a> › How it works</nav>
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
            <thead><tr><th>Time</th><th>What happens</th></tr></thead>
            <tbody>
              @for (d of day; track d[0]) {
                <tr><td><b>{{ d[0] }}</b></td><td style="color:inherit;font-weight:400">{{ d[1] }}</td></tr>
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
    { t: 'Owner adds sites and people', d: 'Send OCTO your site names and share your supervisors’, dealers’ and subcontractors’ contacts. Each one gets a WhatsApp welcome note explaining what to send.' },
    { t: 'Cash handed over is recorded', d: '“Sunil ko 20000 diye Jhatikara” — the engineer is notified and their site cash balance starts.' },
    { t: 'The team sends what they already send', d: 'Expenses as voice notes or bill photos, UPI screenshots, challan photos, haazri group photos and evening progress.' },
    { t: 'OCTO checks and confirms', d: 'Dealers confirm deliveries, site engineers verify subcontractor work, and suspicious entries are flagged to the owner.' },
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
      description: 'Set up OCTO in a day: add sites and people, your team keeps using WhatsApp, and you get a 7 PM summary, dealer confirmations and fraud alerts.',
      path: '/how-it-works',
      jsonLd: [
        seo.breadcrumbs([{ name: 'Home', path: '/' }, { name: 'How it works', path: '/how-it-works' }]),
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
  imports: [RouterLink],
  template: `
    @if (p(); as p) {
      <section class="hero">
        <div class="wrap narrow center">
          <nav class="crumbs" aria-label="Breadcrumb"><a routerLink="/">Home</a> › {{ p.title }}</nav>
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
                <div class="card"><h3>{{ g.title }}</h3><p class="muted">{{ g.text }}</p></div>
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
                <span class="ic">{{ f.icon }}</span>
                <h3>{{ f.title }}</h3>
                <p class="muted">{{ f.short }}</p>
              </a>
            }
          </div>
          <p class="center" style="margin-top:28px">
            @for (o of others(); track o.slug) {
              <a class="more" [routerLink]="['/for', o.slug]" style="margin:0 12px">{{ o.title }} →</a>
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
      jsonLd: [this.seo.breadcrumbs([{ name: 'Home', path: '/' }, { name: p.title, path: `/for/${p.slug}` }])],
    });
  }
}

/* ───────────────────────── Pricing ───────────────────────── */

@Component({
  selector: 'octo-pricing',
  imports: [RouterLink],
  template: `
    <section class="hero">
      <div class="wrap narrow center">
        <nav class="crumbs" aria-label="Breadcrumb"><a routerLink="/">Home</a> › Pricing</nav>
        <h1>Simple plans, priced by the number of sites</h1>
        <p class="lead">Every plan includes unlimited supervisors, dealers and subcontractors on WhatsApp. We share exact pricing on a short call, based on your sites.</p>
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
              <h2 style="font-size:1.4rem;margin:0">{{ t.name }}</h2>
              <p class="muted" style="margin:4px 0 0">{{ t.for }}</p>
              <div class="amt">Talk to us</div>
              <ul>
                @for (f of t.features; track f) {
                  <li>{{ f }}</li>
                }
              </ul>
              <a class="btn" [class.btn-ghost]="!t.hl" routerLink="/contact">Get pricing</a>
            </div>
          }
        </div>
        <p class="center muted" style="margin-top:24px">WhatsApp Business messaging charges from Meta may apply as per their pricing.</p>
      </div>
    </section>
  `,
})
export class PricingPage {
  readonly tiers = [
    { name: 'Starter', for: 'For 1–2 sites', hl: false, features: ['Site cash & imprest', 'UPI screenshot capture', 'Material deliveries with dealer confirmation', 'Daily 7 PM owner summary', 'Hindi voice notes & bill photos'] },
    { name: 'Growth', for: 'For 3–10 sites', hl: true, features: ['Everything in Starter', 'Dealer khata with share links', 'Haazri & weekly hafta', 'Subcontractor verification & payouts', 'Fraud alerts', 'Client RA bill PDFs', 'Web dashboard & CSV export'] },
    { name: 'Enterprise', for: 'For 10+ sites or multiple companies', hl: false, features: ['Everything in Growth', 'Your own WhatsApp Business number', 'Custom reports & exports', 'Priority onboarding and support'] },
  ];
  constructor() {
    const seo = inject(Seo);
    seo.set({
      title: 'Pricing – Plans for Builders & Contractors | OCTO',
      description: 'OCTO plans for 1–2 sites, 3–10 sites and 10+ sites. Unlimited supervisors, dealers and subcontractors on WhatsApp. Get pricing for your sites.',
      path: '/pricing',
      jsonLd: [seo.breadcrumbs([{ name: 'Home', path: '/' }, { name: 'Pricing', path: '/pricing' }])],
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
        <nav class="crumbs" aria-label="Breadcrumb"><a routerLink="/">Home</a> › FAQ</nav>
        <h1>Frequently asked questions</h1>
        <p class="lead">About using OCTO on your construction sites.</p>
      </div>
    </section>
    <section class="faq" style="padding-top:0">
      <div class="wrap narrow">
        @for (f of faqs; track f.q) {
          <details><summary>{{ f.q }}</summary><p>{{ f.a }}</p></details>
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
      description: 'Answers about OCTO: no app install, Hindi voice notes, duplicate bill detection, dealer confirmation, dashboards, labour attendance and RA bills.',
      path: '/faq',
      jsonLd: [
        seo.breadcrumbs([{ name: 'Home', path: '/' }, { name: 'FAQ', path: '/faq' }]),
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
        <nav class="crumbs" aria-label="Breadcrumb"><a routerLink="/">Home</a> › About</nav>
        <h1>We build for the people who build India</h1>
        <div class="prose">
          <p>Indian construction runs on WhatsApp. Owners, engineers, dealers and labour contractors already share bills, photos and voice notes there all day. What is missing is a reliable record of it.</p>
          <p>OCTO turns that everyday WhatsApp traffic into a clean site ledger: cash with each engineer, every payment, every delivery confirmed by the dealer, labour and progress — without asking anyone on site to learn a new app.</p>
          <h2>What we believe</h2>
          <ul>
            <li><b>Meet people where they are.</b> If a supervisor has to change how they work, the data stops coming.</li>
            <li><b>Speak the site’s language.</b> Hindi and Hinglish voice notes are first-class, not an afterthought.</li>
            <li><b>Trust, but verify.</b> Dealers confirm deliveries, engineers verify work, and reused bills are flagged.</li>
            <li><b>Answers over reports.</b> An owner should be able to ask “Rakesh ka kitna baaki?” and get the answer.</li>
          </ul>
        </div>
        <div class="ctas" style="margin-top:26px"><a class="btn btn-lg" routerLink="/contact">Talk to us</a><a class="btn btn-lg btn-ghost" routerLink="/features">See features</a></div>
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
      jsonLd: [seo.breadcrumbs([{ name: 'Home', path: '/' }, { name: 'About', path: '/about' }])],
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
            <nav class="crumbs" aria-label="Breadcrumb"><a routerLink="/">Home</a> › Contact</nav>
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
              <div class="ok" role="status"><b>Thank you, {{ name || 'ji' }}!</b><br />We’ve got your details and will reach you on WhatsApp or a call shortly.</div>
            } @else {
              <form class="form" (ngSubmit)="submit()" #f="ngForm">
                <div class="row">
                  <label>Your name<input name="name" [(ngModel)]="name" required autocomplete="name" /></label>
                  <label>Mobile (WhatsApp)<input name="phone" [(ngModel)]="phone" required inputmode="numeric" autocomplete="tel" placeholder="98765 43210" /></label>
                </div>
                <div class="row">
                  <label>Company<input name="company" [(ngModel)]="company" autocomplete="organization" /></label>
                  <label>City<input name="city" [(ngModel)]="city" autocomplete="address-level2" /></label>
                </div>
                <div class="row">
                  <label>Number of sites
                    <select name="sites" [(ngModel)]="sites">
                      <option value="">Select</option>
                      <option>1–2</option><option>3–5</option><option>6–10</option><option>10+</option>
                    </select>
                  </label>
                  <label>You are
                    <select name="role" [(ngModel)]="role">
                      <option value="">Select</option>
                      <option>Builder / Owner</option><option>Contractor</option><option>Site engineer</option><option>Subcontractor</option><option>Material dealer</option><option>Other</option>
                    </select>
                  </label>
                </div>
                <label>Anything we should know? (optional)<textarea name="message" [(ngModel)]="message"></textarea></label>
                <label class="hp" aria-hidden="true">Website<input name="website" [(ngModel)]="website" tabindex="-1" autocomplete="off" /></label>
                @if (error()) {
                  <p class="err" role="alert">{{ error() }}</p>
                }
                <button class="btn btn-lg" [disabled]="busy()">{{ busy() ? 'Sending…' : 'Request my demo' }}</button>
                <p class="muted" style="font-size:.85rem;margin:0">By submitting, you agree to be contacted on WhatsApp or phone. See our <a routerLink="/privacy">privacy policy</a>.</p>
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
      jsonLd: [seo.breadcrumbs([{ name: 'Home', path: '/' }, { name: 'Contact', path: '/contact' }])],
    });
  }

  async submit() {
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
        <nav class="crumbs" aria-label="Breadcrumb"><a routerLink="/">Home</a> › {{ doc().title }}</nav>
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
      { h: 'Who we are', p: ['OCTO is a WhatsApp-based bookkeeping assistant for construction contractors. Site owners, site engineers, material dealers and subcontractors message OCTO to record site expenses, cash advances, UPI payments, material deliveries, attendance and work progress.'] },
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
      { h: 'Who can see your data', p: ['Records belong to the company you work with. The company owner can see the ledger, payments, deliveries and alerts for their company. Supervisors see their own sites and balances. Dealers and subcontractors see only their own deliveries, work and statements.', 'Messages are delivered through Meta’s WhatsApp Business Platform, which is subject to Meta’s own terms and privacy policy.'] },
      { h: 'Cookies and storage', p: ['The public website does not use advertising or tracking cookies. Signed-in areas (dashboard and console) keep a login token in your browser’s local storage to keep you signed in.'] },
      { h: 'Storage and retention', p: ['Data is stored in secured cloud databases. Financial records are kept while the company uses OCTO and as long as needed for accounting purposes, unless deletion is requested.'] },
      { h: 'Your choices', p: ['You can stop using OCTO at any time by not messaging it. To access, correct or delete your data, contact us through the contact page or on WhatsApp.'] },
    ],
  },
  terms: {
    title: 'Terms of Service',
    updated: '12 December 2026',
    description: 'The terms for using OCTO, the WhatsApp-first site ledger for construction businesses.',
    sections: [
      { h: 'The service', p: ['OCTO helps construction businesses record site expenses, payments, material deliveries, labour and progress from WhatsApp messages, and produces summaries, statements and bills from those records.'] },
      { h: 'Your account and your team', p: ['The company owner decides who is added to OCTO and is responsible for having the consent of the people they add. Each user is responsible for the accuracy of what they send.'] },
      { h: 'Records and reports', p: ['OCTO interprets messages automatically and may occasionally misread them. Entries can be corrected or undone. Summaries, RA bills and statements are aids for your business; please review them before relying on them for payments, tax or contractual purposes.'] },
      { h: 'Acceptable use', p: ['Do not use OCTO to send unlawful content, to impersonate others, or to attempt to access another company’s data.'] },
      { h: 'Third-party services', p: ['OCTO relies on Meta’s WhatsApp Business Platform, cloud hosting and AI service providers. Their availability and terms also apply.'] },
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
        <nav class="crumbs" aria-label="Breadcrumb"><a routerLink="/">Home</a> › Blog</nav>
        <h1>The OCTO blog</h1>
        <p class="lead">Practical guides on site accounts, billing and running construction projects in India.</p>
      </div>
    </section>
    <section style="padding-top:0">
      <div class="wrap">
        <div class="grid g2">
          @for (p of posts; track p.slug) {
            <a class="card" [routerLink]="['/blog', p.slug]">
              <p class="meta-line">{{ p.date }} · {{ p.readMins }} min read</p>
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
  constructor() {
    const seo = inject(Seo);
    seo.set({
      title: 'Blog – Construction Site Accounts, Billing & Operations | OCTO',
      description: 'Guides for Indian builders and contractors on tracking site expenses, RA bills, dealer accounts and labour.',
      path: '/blog',
      jsonLd: [
        seo.breadcrumbs([{ name: 'Home', path: '/' }, { name: 'Blog', path: '/blog' }]),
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
            <nav class="crumbs" aria-label="Breadcrumb"><a routerLink="/">Home</a> › <a routerLink="/blog">Blog</a> › {{ p.title }}</nav>
            <h1 style="font-size:clamp(1.8rem,4vw,2.7rem)">{{ p.title }}</h1>
            <p class="meta-line">By the OCTO team · <time [attr.datetime]="p.date">{{ p.date }}</time> · {{ p.readMins }} min read</p>
            <div class="tags">
              @for (t of p.tags; track t) {
                <span class="tag">{{ t }}</span>
              }
            </div>
            <div class="prose" style="margin-top:26px">
              <p><b>{{ p.description }}</b></p>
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
              <p style="margin-top:30px">Next: <a class="more" [routerLink]="['/blog', n.slug]">{{ n.title }}</a></p>
            }
          </div>
        </section>
      </article>
    }
  `,
})
export class BlogPostPage implements OnInit {
  readonly slug = input<string>();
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
        this.seo.breadcrumbs([{ name: 'Home', path: '/' }, { name: 'Blog', path: '/blog' }, { name: p.title, path }]),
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

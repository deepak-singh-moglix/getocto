import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Seo } from '../seo';
import { Icon } from '../icons';
import { DashPreview } from '../previews';
import { ENTERPRISE } from '../site-data';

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

import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Seo } from '../seo';
import { Icon } from '../icons';
import { SECURITY } from '../site-data';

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

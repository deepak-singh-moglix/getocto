import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Seo } from '../seo';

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

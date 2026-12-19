import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Seo } from '../seo';
import { FAQS } from '../site-data';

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

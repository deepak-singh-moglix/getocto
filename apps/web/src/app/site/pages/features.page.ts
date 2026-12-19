import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Seo } from '../seo';
import { Icon } from '../icons';
import { ChatMock } from '../previews';
import { FEATURES } from '../site-data';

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

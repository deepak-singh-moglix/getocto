import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Seo } from '../seo';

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

import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Seo } from '../seo';
import { POSTS } from '../site-data';
import { dateText } from './shared';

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

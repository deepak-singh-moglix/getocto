import { Component, computed, inject, input, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Seo } from '../seo';
import { POSTS } from '../site-data';
import { dateText } from './shared';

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

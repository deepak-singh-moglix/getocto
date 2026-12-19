import { Component, computed, inject, input, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Seo } from '../seo';
import { Icon } from '../icons';
import { PERSONAS } from '../site-data';
import { featureById } from './shared';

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

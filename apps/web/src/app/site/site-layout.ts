import { ViewportScroller } from '@angular/common';
import { Component, inject, ViewEncapsulation } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { SiteConfig } from './seo';
import { NAV, PERSONAS } from './site-data';

/** Public website shell: header, footer and the floating WhatsApp button. */
@Component({
  selector: 'octo-site',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="site">
      <a class="skip" href="#main">Skip to content</a>
      <header class="hdr">
        <div class="wrap hdr-in">
          <a routerLink="/" class="logo" aria-label="OCTO home">
            <img src="/favicon.svg" width="30" height="30" alt="" />
            <span>OCTO</span>
          </a>
          <input type="checkbox" id="nav-toggle" class="nav-toggle" [checked]="menuOpen" (change)="menuOpen = !menuOpen" aria-label="Open menu" />
          <label for="nav-toggle" class="burger" aria-hidden="true"><span></span><span></span><span></span></label>
          <nav class="nav" aria-label="Main">
            @for (n of nav; track n.path) {
              <a [routerLink]="n.path" routerLinkActive="on">{{ n.label }}</a>
            }
            <a class="sign" routerLink="/dash/login">Sign in</a>
            <a class="btn" routerLink="/contact">Book a demo</a>
          </nav>
        </div>
      </header>

      <main id="main"><router-outlet /></main>

      <footer class="ftr">
        <div class="wrap ftr-grid">
          <div>
            <a routerLink="/" class="logo"><img src="/favicon.svg" width="28" height="28" alt="" /><span>OCTO</span></a>
            <p class="muted">The WhatsApp-first site ledger for Indian builders and contractors: site cash, UPI, material, labour, budgets and client bills.</p>
          </div>
          <div>
            <h3>Product</h3>
            <a routerLink="/product">Product tour</a>
            <a routerLink="/features">Features</a>
            <a routerLink="/how-it-works">How it works</a>
            <a routerLink="/pricing">Pricing</a>
          </div>
          <div>
            <h3>Solutions</h3>
            @for (p of personas; track p.slug) {
              <a [routerLink]="['/for', p.slug]">{{ p.label }}</a>
            }
            <a routerLink="/enterprise">Enterprise</a>
          </div>
          <div>
            <h3>Trust</h3>
            <a routerLink="/security">Security &amp; data</a>
            <a routerLink="/privacy">Privacy</a>
            <a routerLink="/terms">Terms</a>
          </div>
          <div>
            <h3>Company</h3>
            <a routerLink="/about">About</a>
            <a routerLink="/blog">Blog</a>
            <a routerLink="/faq">FAQ</a>
            <a routerLink="/contact">Contact</a>
          </div>
        </div>
        <div class="wrap ftr-bottom">
          <span>© {{ year }} OCTO ConTech</span>
          <span>Made in India, for Indian construction sites</span>
        </div>
      </footer>

      <a class="wa-fab" [href]="cfg.waLink" [attr.target]="cfg.waIsExternal ? '_blank' : null" rel="noopener" aria-label="Chat with OCTO on WhatsApp">
        <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
          <path
            fill="currentColor"
            d="M16 3a13 13 0 0 0-11.2 19.6L3 29l6.6-1.7A13 13 0 1 0 16 3Zm0 23.7c-2 0-4-.5-5.7-1.6l-.4-.2-3.9 1 1-3.8-.3-.4A10.7 10.7 0 1 1 16 26.7Zm5.9-8c-.3-.2-1.9-.9-2.2-1s-.5-.2-.7.2-.8 1-1 1.2-.4.2-.7 0a8.8 8.8 0 0 1-4.4-3.8c-.3-.6.3-.5 1-1.7.1-.2 0-.4 0-.6l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6a1.2 1.2 0 0 0-.9.4 3.7 3.7 0 0 0-1.1 2.7 6.4 6.4 0 0 0 1.3 3.4 14.7 14.7 0 0 0 5.7 5c2.1.9 2.9 1 4 .8a3.4 3.4 0 0 0 2.2-1.6 2.8 2.8 0 0 0 .2-1.6c0-.2-.3-.3-.6-.5Z"
          />
        </svg>
      </a>
    </div>
  `,
  styleUrl: './site.scss',
})
export class SiteLayout {
  readonly cfg = inject(SiteConfig);
  readonly nav = NAV;
  readonly personas = PERSONAS;
  readonly year = new Date().getFullYear();
  menuOpen = false;

  constructor() {
    // Anchor links (/features#upi) land below the sticky 66px header, not under it.
    inject(ViewportScroller).setOffset([0, 84]);
    inject(Router)
      .events.pipe(filter((e) => e instanceof NavigationEnd))
      .subscribe(() => (this.menuOpen = false));
  }
}

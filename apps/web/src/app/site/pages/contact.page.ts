import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { Component, inject, input, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Seo, SiteConfig } from '../seo';

@Component({
  selector: 'octo-contact',
  imports: [RouterLink, FormsModule],
  template: `
    <section class="hero">
      <div class="wrap">
        <div class="grid g2" style="align-items:start;gap:48px">
          <div>
            <h1>Book a free demo</h1>
            <p class="lead">Tell us about your sites. We’ll call you back, show OCTO on your own data and help you start with one site.</p>
            <ul class="prose">
              <li>20 minutes, on a call or video</li>
              <li>Set up with your real sites and team</li>
              <li>Hindi or English — your choice</li>
            </ul>
            @if (cfg.waIsExternal) {
              <p style="margin-top:20px"><a class="btn btn-wa btn-lg" [href]="cfg.waLink" target="_blank" rel="noopener">Or chat on WhatsApp</a></p>
            }
          </div>
          <div class="card">
            @if (done()) {
              <div class="ok" role="status">
                <b>Thank you, {{ name || 'ji' }}!</b><br />We’ve got your details and will reach you on WhatsApp or a call shortly.
              </div>
            } @else {
              <form class="form" (ngSubmit)="submit()" #f="ngForm">
                <div class="row">
                  <label>Your name<input name="name" [(ngModel)]="name" required autocomplete="name" /></label>
                  <label
                    >Mobile (WhatsApp)<input name="phone" [(ngModel)]="phone" required inputmode="numeric" autocomplete="tel" placeholder="98765 43210"
                  /></label>
                </div>
                <div class="row">
                  <label>Company<input name="company" [(ngModel)]="company" autocomplete="organization" /></label>
                  <label>City<input name="city" [(ngModel)]="city" autocomplete="address-level2" /></label>
                </div>
                <div class="row">
                  <label
                    >Number of sites
                    <select name="sites" [(ngModel)]="sites">
                      <option value="">Select</option>
                      <option>1–2</option>
                      <option>3–5</option>
                      <option>6–10</option>
                      <option>10+</option>
                    </select>
                  </label>
                  <label
                    >You are
                    <select name="role" [(ngModel)]="role">
                      <option value="">Select</option>
                      <option>Builder / Owner</option>
                      <option>Contractor</option>
                      <option>Site engineer</option>
                      <option>Subcontractor</option>
                      <option>Material dealer</option>
                      <option>Other</option>
                    </select>
                  </label>
                </div>
                <label>Anything we should know? (optional)<textarea name="message" [(ngModel)]="message"></textarea></label>
                <label class="hp" aria-hidden="true">Website<input name="website" [(ngModel)]="website" tabindex="-1" autocomplete="off" /></label>
                @if (error()) {
                  <p class="err" role="alert">{{ error() }}</p>
                }
                <button class="btn btn-lg" [disabled]="busy()">{{ busy() ? 'Sending…' : 'Request my demo' }}</button>
                <p class="muted" style="font-size:.85rem;margin:0">
                  By submitting, you agree to be contacted on WhatsApp or phone. See our <a routerLink="/privacy">privacy policy</a>.
                </p>
              </form>
            }
          </div>
        </div>
      </div>
    </section>
  `,
})
export class ContactPage {
  readonly cfg = inject(SiteConfig);
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  readonly busy = signal(false);
  readonly done = signal(false);
  readonly error = signal('');
  name = '';
  phone = '';
  company = '';
  city = '';
  sites = '';
  role = '';
  message = '';
  website = '';

  constructor() {
    const seo = inject(Seo);
    seo.set({
      title: 'Book a Free Demo – OCTO Site Ledger on WhatsApp',
      description: 'Book a free 20-minute demo of OCTO with your own construction sites. Track site cash, UPI, material and labour on WhatsApp.',
      path: '/contact',
      jsonLd: [
        seo.breadcrumbs([
          { name: 'Home', path: '/' },
          { name: 'Contact', path: '/contact' },
        ]),
      ],
    });
  }

  async submit() {
    // A second click before the button re-renders as disabled must not send a second lead.
    if (this.busy()) return;
    const digits = this.phone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
    if (!this.name.trim()) return this.error.set('Please enter your name.');
    if (!/^[6-9]\d{9}$/.test(digits)) return this.error.set('Please enter a valid 10-digit mobile number.');
    this.error.set('');
    this.busy.set(true);
    try {
      const q = this.route.snapshot.queryParamMap;
      await firstValueFrom(
        this.http.post('/api/leads', {
          name: this.name,
          phone: digits,
          company: this.company,
          city: this.city,
          sites: this.sites,
          role: this.role,
          message: this.message,
          website: this.website,
          source: typeof document !== 'undefined' ? document.referrer || null : null,
          utm: Object.fromEntries(['utm_source', 'utm_medium', 'utm_campaign'].map((k) => [k, q.get(k)]).filter(([, v]) => v)),
        }),
      );
      this.done.set(true);
    } catch (e: any) {
      this.error.set(e?.status === 429 ? 'Too many requests — please try again in a while.' : 'Could not send. Please try again, or message us on WhatsApp.');
    } finally {
      this.busy.set(false);
    }
  }
}

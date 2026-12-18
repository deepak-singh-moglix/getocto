import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Auth } from '../auth';
import { Icon } from '../ui/icon';
import type { TokenResponse } from '@octo/shared';

@Component({
  selector: 'octo-admin-login',
  imports: [FormsModule, RouterLink, Icon],
  host: { class: 'o-admin' },
  template: `
    <section class="hero">
      <div class="hero-brand">
        <img src="/favicon.svg" alt="" />
        <span>OCTO</span>
      </div>
      <div class="hero-copy">
        <h2>Site finance, straight from WhatsApp.</h2>
        <p>Engineers send voice notes, bills and UPI screenshots. OCTO turns them into a verified ledger the owner can trust.</p>
        <ul>
          <li>
            <octo-icon name="ledger" [size]="18" /><span><b>Append-only ledger</b> with imprest wallets per engineer and site</span>
          </li>
          <li>
            <octo-icon name="shield" [size]="18" /><span><b>Fraud signals</b>: duplicate bills, reused UTRs, rate spikes</span>
          </li>
          <li>
            <octo-icon name="truck" [size]="18" /><span><b>Dealer-verified deliveries</b> confirmed on WhatsApp</span>
          </li>
          <li>
            <octo-icon name="clock" [size]="18" /><span><b>Daily owner summary</b> as a PDF at 7 PM</span>
          </li>
        </ul>
      </div>
      <div class="hero-foot">© {{ year }} OCTO · Operations Console</div>
    </section>

    <section class="panel">
      <form class="form" (ngSubmit)="submit()" novalidate>
        <div class="mobile-brand"><img src="/favicon.svg" alt="" /> OCTO</div>
        <div class="head">
          <h1>Sign in to the console</h1>
          <p>Administrator access to data, scheduler and conversations.</p>
        </div>

        @if (error()) {
          <div class="err" role="alert"><octo-icon name="alert" [size]="16" /> {{ error() }}</div>
        }

        <label class="field">
          <span>Username</span>
          <span class="input">
            <octo-icon name="user" [size]="16" />
            <input name="u" [(ngModel)]="username" autocomplete="username" required />
          </span>
        </label>

        <label class="field">
          <span>Password</span>
          <span class="input">
            <octo-icon name="lock" [size]="16" />
            <input
              name="p"
              [type]="show() ? 'text' : 'password'"
              [(ngModel)]="password"
              autocomplete="current-password"
              required
              autofocus
              (keyup)="caps.set($any($event).getModifierState?.('CapsLock') ?? false)"
            />
            <button type="button" class="peek" (click)="show.set(!show())" [attr.aria-label]="show() ? 'Hide password' : 'Show password'">
              <octo-icon [name]="show() ? 'eye-off' : 'eye'" [size]="16" />
            </button>
          </span>
          @if (caps()) {
            <span class="caps">Caps Lock is on</span>
          }
        </label>

        <button type="submit" class="o-btn primary submit" [disabled]="busy() || !username || !password">
          @if (busy()) {
            <span class="spin"></span> Signing in…
          } @else {
            Sign in <octo-icon name="arrow" [size]="16" />
          }
        </button>

        <div class="note">
          <octo-icon name="shield" [size]="14" /><span>Credentials are set by <code>ADMIN_USERNAME</code> / <code>ADMIN_PASSWORD</code> on the server.</span>
        </div>

        <div class="divider"><span>or</span></div>
        <a class="o-btn alt" routerLink="/login"><octo-icon name="chat" [size]="16" /> Open the WhatsApp simulator</a>
      </form>
    </section>
  `,
  styles: `
    :host {
      min-height: 100vh;
      display: grid;
      grid-template-columns: minmax(0, 1.05fr) minmax(420px, 1fr);
    }
    @media (max-width: 900px) {
      :host {
        grid-template-columns: 1fr;
      }
      .hero {
        display: none !important;
      }
      .mobile-brand {
        display: flex !important;
      }
    }

    .hero {
      position: relative;
      overflow: hidden;
      color: #e2e8f0;
      padding: 40px 56px;
      display: flex;
      flex-direction: column;
      background:
        radial-gradient(900px 500px at 10% 0%, rgba(20, 184, 166, 0.28), transparent 60%),
        radial-gradient(700px 500px at 100% 100%, rgba(37, 99, 235, 0.22), transparent 60%), #0b1220;
    }
    .hero::after {
      content: '';
      position: absolute;
      inset: 0;
      pointer-events: none;
      opacity: 0.35;
      background-image: linear-gradient(rgba(255, 255, 255, 0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255, 255, 255, 0.04) 1px, transparent 1px);
      background-size: 40px 40px;
      mask-image: radial-gradient(ellipse at 30% 30%, #000 30%, transparent 75%);
    }
    .hero > * {
      position: relative;
      z-index: 1;
    }
    .hero-brand {
      display: flex;
      align-items: center;
      gap: 12px;
      font-weight: 700;
      letter-spacing: 0.1em;
      color: #fff;
      font-size: 16px;
    }
    .hero-brand img {
      width: 36px;
      height: 36px;
    }
    .hero-copy {
      margin: auto 0;
      max-width: 520px;
    }
    .hero-copy h2 {
      font-size: 36px;
      line-height: 1.15;
      letter-spacing: -0.02em;
      color: #fff;
      margin: 0 0 14px;
      font-weight: 700;
    }
    .hero-copy p {
      font-size: 16px;
      color: #94a3b8;
      margin: 0 0 28px;
      line-height: 1.55;
    }
    .hero-copy ul {
      list-style: none;
      padding: 0;
      margin: 0;
      display: grid;
      gap: 14px;
    }
    .hero-copy li {
      display: flex;
      gap: 12px;
      align-items: flex-start;
      font-size: 14.5px;
      color: #cbd5e1;
    }
    .hero-copy li octo-icon {
      color: #2dd4bf;
      margin-top: 1px;
      padding: 7px;
      background: rgba(45, 212, 191, 0.1);
      border-radius: 8px;
      box-sizing: content-box;
    }
    .hero-copy li b {
      color: #fff;
      font-weight: 600;
    }
    .hero-foot {
      font-size: 12.5px;
      color: #64748b;
    }

    .panel {
      display: grid;
      place-items: center;
      padding: 40px 24px;
    }
    .form {
      width: min(420px, 100%);
      display: grid;
      gap: 18px;
      padding: 36px 34px;
      border-radius: 24px;
      background: var(--o-glass);
      border: 1px solid var(--o-glass-border);
      box-shadow: var(--o-glass-highlight), var(--o-shadow-lg);
      -webkit-backdrop-filter: var(--o-blur);
      backdrop-filter: var(--o-blur);
      animation: o-rise 0.4s cubic-bezier(0.2, 0.7, 0.2, 1);
    }
    .mobile-brand {
      display: none;
      align-items: center;
      gap: 10px;
      font-weight: 700;
      letter-spacing: 0.1em;
    }
    .mobile-brand img {
      width: 32px;
      height: 32px;
    }
    .head h1 {
      margin: 0 0 6px;
      font-size: 26px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .head p {
      margin: 0;
      color: var(--o-text-2);
      font-size: 14px;
    }
    .err {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 12px;
      border-radius: 8px;
      background: var(--o-danger-soft);
      color: var(--o-danger-ink);
      font-size: 13.5px;
      font-weight: 500;
    }
    .field {
      display: grid;
      gap: 7px;
    }
    .field > span:first-child {
      font-size: 13px;
      font-weight: 600;
      color: var(--o-text);
    }
    .input {
      position: relative;
      display: flex;
      align-items: center;
      height: 44px;
      border: 1px solid var(--o-glass-border);
      border-radius: 12px;
      background: var(--o-glass-soft);
      box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.05);
      transition:
        border-color 0.12s,
        box-shadow 0.12s;
    }
    .input:focus-within {
      border-color: var(--o-primary);
      box-shadow: 0 0 0 3px var(--o-primary-soft);
    }
    .input > octo-icon {
      color: var(--o-text-3);
      margin: 0 10px 0 12px;
    }
    .input input {
      flex: 1;
      min-width: 0;
      height: 100%;
      border: 0;
      outline: none;
      background: transparent;
      font: inherit;
      font-size: 14.5px;
      color: var(--o-text);
    }
    .peek {
      border: 0;
      background: transparent;
      color: var(--o-text-3);
      cursor: pointer;
      height: 100%;
      padding: 0 12px;
      display: grid;
      place-items: center;
    }
    .peek:hover {
      color: var(--o-text);
    }
    .caps {
      font-size: 12px;
      color: var(--o-warn);
      font-weight: 500;
    }
    .submit {
      height: 44px;
      font-size: 14.5px;
      font-weight: 600;
      margin-top: 4px;
    }
    .spin {
      width: 15px;
      height: 15px;
      border: 2px solid rgba(255, 255, 255, 0.4);
      border-top-color: #fff;
      border-radius: 50%;
      animation: spin 0.7s linear infinite;
    }
    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }
    .note {
      display: flex;
      gap: 8px;
      align-items: flex-start;
      font-size: 12.5px;
      color: var(--o-text-3);
      line-height: 1.45;
    }
    .note octo-icon {
      margin-top: 2px;
    }
    .note code {
      font-size: 11.5px;
      background: var(--o-surface-2);
      border: 1px solid var(--o-border);
      padding: 0 4px;
      border-radius: 4px;
    }
    .divider {
      display: flex;
      align-items: center;
      gap: 12px;
      color: var(--o-text-3);
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
    }
    .divider::before,
    .divider::after {
      content: '';
      flex: 1;
      height: 1px;
      background: var(--o-border);
    }
    .alt {
      height: 42px;
      text-decoration: none;
    }
  `,
})
export class AdminLogin {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly show = signal(false);
  readonly caps = signal(false);
  readonly year = new Date().getFullYear();
  username = 'admin';
  password = '';

  constructor() {
    if (this.auth.adminToken) this.router.navigateByUrl('/admin');
  }

  async submit() {
    if (!this.username || !this.password) return;
    this.error.set('');
    this.busy.set(true);
    try {
      const r = await firstValueFrom(this.http.post<TokenResponse>('/api/auth/admin/login', { username: this.username, password: this.password }));
      this.auth.adminToken = r.token;
      await this.router.navigateByUrl('/admin');
    } catch (e: any) {
      this.error.set(e?.status === 401 ? 'Incorrect username or password.' : 'Could not reach the server. Try again.');
    } finally {
      this.busy.set(false);
    }
  }
}

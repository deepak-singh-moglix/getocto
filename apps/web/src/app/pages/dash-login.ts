import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Auth } from '../auth';
import type { TokenResponse } from '@octo/shared';

/**
 * Dashboard login. `/d/<token>` is the magic link OCTO sends on WhatsApp ("dashboard");
 * `/dash/login` asks for the phone number and a one-time code sent on WhatsApp.
 */
@Component({
  selector: 'octo-dash-login',
  imports: [FormsModule],
  template: `
    <main>
      <div class="card">
        <div class="brand">OCTO</div>
        <h1>Dashboard</h1>
        @if (magic()) {
          <p class="muted">{{ error() || 'Opening your dashboard…' }}</p>
          @if (error()) {
            <button (click)="magic.set(false); error.set('')">Log in with a code instead</button>
          }
        } @else if (!sent()) {
          <p class="muted">WhatsApp par OCTO ko "dashboard" likhein — link aa jayega. Ya code se login karein:</p>
          <form (ngSubmit)="request()">
            <label for="ph">Mobile number</label>
            <div class="phone">
              <span>+91</span><input id="ph" name="ph" [(ngModel)]="phone" inputmode="numeric" maxlength="10" placeholder="98765 43210" />
            </div>
            <button [disabled]="busy() || phone.replace(spaces, '').length !== 10">Send code on WhatsApp</button>
          </form>
        } @else {
          <p class="muted">Code WhatsApp par bheja: +91 {{ phone }}</p>
          <form (ngSubmit)="verify()">
            <label for="code">6-digit code</label>
            <input id="code" name="code" [(ngModel)]="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" />
            <button [disabled]="busy() || code.length !== 6">Log in</button>
            <a (click)="sent.set(false)">Change number</a>
          </form>
        }
        @if (error() && !magic()) {
          <div class="err">{{ error() }}</div>
        }
      </div>
    </main>
  `,
  styles: `
    :host {
      display: block;
      min-height: 100vh;
      background: #f6f7f9;
      color: #1f2a37;
      font:
        14px/1.45 system-ui,
        -apple-system,
        'Segoe UI',
        sans-serif;
    }
    main {
      display: grid;
      place-items: center;
      min-height: 100vh;
      padding: 16px;
    }
    .card {
      width: 100%;
      max-width: 360px;
      background: #fff;
      border: 1px solid #e5e7eb;
      border-radius: 16px;
      padding: 26px 24px;
      box-shadow: 0 10px 30px rgba(15, 118, 110, 0.08);
    }
    .brand {
      color: #0f766e;
      font-weight: 800;
      letter-spacing: 0.1em;
      font-size: 12px;
    }
    h1 {
      margin: 4px 0 6px;
      font-size: 22px;
    }
    .muted {
      color: #6b7280;
      margin: 0 0 16px;
    }
    label {
      display: block;
      font-size: 12px;
      color: #6b7280;
      margin: 0 0 6px;
    }
    input {
      width: 100%;
      box-sizing: border-box;
      padding: 11px 12px;
      border: 1px solid #d1d5db;
      border-radius: 10px;
      font: inherit;
      font-size: 16px;
    }
    input:focus {
      outline: none;
      border-color: #0f766e;
      box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.15);
    }
    .phone {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .phone span {
      color: #6b7280;
    }
    button {
      width: 100%;
      margin-top: 14px;
      padding: 11px;
      border: 0;
      border-radius: 10px;
      background: #0f766e;
      color: #fff;
      font: inherit;
      font-weight: 600;
      cursor: pointer;
    }
    button:disabled {
      opacity: 0.5;
      cursor: default;
    }
    a {
      display: block;
      margin-top: 12px;
      text-align: center;
      color: #0f766e;
      cursor: pointer;
    }
    .err {
      margin-top: 12px;
      color: #b91c1c;
    }
  `,
})
export class DashLogin implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(Auth);
  readonly spaces = /\D/g;
  readonly magic = signal(false);
  readonly sent = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  phone = '';
  code = '';

  async ngOnInit() {
    const token = this.route.snapshot.paramMap.get('token');
    if (!token) return;
    this.magic.set(true);
    try {
      const r = await firstValueFrom(this.http.post<TokenResponse>('/api/dash/magic', { token }));
      this.auth.dashToken = r.token;
      await this.router.navigateByUrl('/dash', { replaceUrl: true });
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'Link expired. WhatsApp par "dashboard" likh kar naya link lein.');
    }
  }

  async request() {
    this.busy.set(true);
    this.error.set('');
    try {
      await firstValueFrom(this.http.post('/api/dash/otp/request', { phone: this.phone.replace(/\D/g, '') }));
      this.sent.set(true);
    } catch {
      this.error.set('Code nahi bhej paaye. Dobara try karein.');
    } finally {
      this.busy.set(false);
    }
  }

  async verify() {
    this.busy.set(true);
    this.error.set('');
    try {
      const r = await firstValueFrom(this.http.post<TokenResponse>('/api/dash/otp/verify', { phone: this.phone.replace(/\D/g, ''), code: this.code }));
      this.auth.dashToken = r.token;
      await this.router.navigateByUrl('/dash');
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'Galat code');
    } finally {
      this.busy.set(false);
    }
  }
}

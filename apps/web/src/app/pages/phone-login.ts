import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Auth } from '../auth';
import { ChatStore } from '../chat-store';

const DEMO = [
  { phone: '9999000001', label: 'Harshit · Owner' },
  { phone: '9999000002', label: 'Sunil · Site engineer' },
  { phone: '9999000003', label: 'Vikas · 2 sites' },
  { phone: '9999000004', label: 'Rakesh Traders · Dealer' },
];

@Component({
  selector: 'octo-phone-login',
  imports: [FormsModule, RouterLink],
  host: { class: 'o-sim' },
  template: `
    <div class="card">
      <img class="logo" src="/favicon.svg" alt="OCTO" />
      <h1>OCTO</h1>
      <p class="tag">Site ka hisaab, sirf WhatsApp par</p>

      <form (ngSubmit)="submit()">
        <label for="phone">Enter your phone number</label>
        <div class="phone">
          <span class="cc">🇮🇳 +91</span>
          <input
            id="phone"
            name="phone"
            [(ngModel)]="phone"
            inputmode="numeric"
            maxlength="10"
            placeholder="98765 43210"
            autocomplete="tel-national"
            autofocus
          />
        </div>
        @if (error()) {
          <div class="err">{{ error() }}</div>
        }
        <button type="submit" [disabled]="busy() || !valid()">{{ busy() ? 'Opening…' : 'Continue' }}</button>
      </form>

      <p class="note">Test simulator: no OTP. A new number starts owner sign-up.</p>
      <div class="demo">
        <span>Demo numbers (after Seed demo in admin):</span>
        @for (d of demo; track d.phone) {
          <button type="button" (click)="phone = d.phone; submit()">{{ d.label }}</button>
        }
      </div>
    </div>
    <a class="admin" routerLink="/admin/login">Admin login →</a>
  `,
  styles: `
    :host {
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 18px;
      padding: 24px;
    }
    .card {
      width: min(420px, 100%);
      border-radius: 28px;
      padding: 36px 30px 26px;
      text-align: center;
      color: var(--ink);
      background: var(--o-glass);
      border: 1px solid var(--o-glass-border);
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.08),
        0 40px 90px -30px rgba(0, 0, 0, 0.85);
      -webkit-backdrop-filter: var(--o-blur);
      backdrop-filter: var(--o-blur);
      animation: rise 0.4s cubic-bezier(0.2, 0.7, 0.2, 1);
    }
    @keyframes rise {
      from {
        opacity: 0;
        transform: translateY(10px);
      }
    }
    .logo {
      width: 68px;
      height: 68px;
      margin: 0 auto 12px;
      display: block;
      border-radius: 20px;
      box-shadow: 0 12px 34px -10px rgba(45, 212, 191, 0.85);
    }
    h1 {
      margin: 4px 0 0;
      letter-spacing: 0.14em;
      font-size: 26px;
      font-weight: 750;
    }
    .tag {
      color: var(--muted);
      margin: 6px 0 26px;
    }
    form {
      display: grid;
      gap: 12px;
      text-align: left;
    }
    label {
      font-weight: 600;
      font-size: 13px;
      color: var(--muted);
    }
    .phone {
      display: flex;
      border-radius: 16px;
      overflow: hidden;
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.1);
      box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.3);
      transition:
        border-color 0.15s,
        box-shadow 0.15s;
    }
    .phone:focus-within {
      border-color: rgba(45, 212, 191, 0.6);
      box-shadow: 0 0 0 4px rgba(45, 212, 191, 0.14);
    }
    .cc {
      padding: 14px;
      color: #5eead4;
      font-weight: 650;
      white-space: nowrap;
      border-right: 1px solid rgba(255, 255, 255, 0.08);
      background: rgba(45, 212, 191, 0.06);
    }
    .phone input {
      flex: 1;
      border: 0;
      background: transparent;
      color: var(--ink);
      padding: 14px;
      font: inherit;
      font-size: 18px;
      letter-spacing: 1.5px;
      outline: none;
      min-width: 0;
    }
    .phone input::placeholder {
      color: rgba(148, 160, 181, 0.6);
    }
    button[type='submit'] {
      padding: 14px;
      border: 0;
      border-radius: 16px;
      color: #042f2b;
      font: inherit;
      font-weight: 750;
      font-size: 15.5px;
      cursor: pointer;
      margin-top: 4px;
      background: linear-gradient(135deg, #2dd4bf, #34d399);
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.35),
        var(--o-glow);
      transition:
        transform 0.15s,
        filter 0.15s;
    }
    button[type='submit']:hover:not(:disabled) {
      transform: translateY(-1px);
      filter: brightness(1.06);
    }
    button[type='submit']:disabled {
      opacity: 0.4;
      cursor: default;
      box-shadow: none;
    }
    .err {
      color: #fda4af;
      font-size: 13px;
    }
    .note {
      color: var(--muted);
      font-size: 12.5px;
      margin: 20px 0 10px;
    }
    .demo {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      justify-content: center;
      font-size: 12px;
      color: var(--muted);
    }
    .demo span {
      width: 100%;
      margin-bottom: 2px;
    }
    .demo button {
      border: 1px solid rgba(255, 255, 255, 0.1);
      background: rgba(255, 255, 255, 0.05);
      color: rgba(238, 242, 248, 0.85);
      border-radius: 12px;
      padding: 7px 12px;
      font: inherit;
      font-size: 12px;
      cursor: pointer;
      transition: all 0.15s;
    }
    .demo button:hover {
      border-color: rgba(45, 212, 191, 0.5);
      color: #5eead4;
      background: rgba(45, 212, 191, 0.08);
    }
    .admin {
      color: var(--muted);
      font-size: 13px;
      text-decoration: none;
      padding: 8px 14px;
      border-radius: 12px;
      transition:
        background 0.15s,
        color 0.15s;
    }
    .admin:hover {
      color: var(--ink);
      background: rgba(255, 255, 255, 0.05);
    }
  `,
})
export class PhoneLogin {
  private readonly chat = inject(ChatStore);
  private readonly router = inject(Router);
  readonly demo = DEMO;
  readonly busy = signal(false);
  readonly error = signal('');
  phone = '';

  valid() {
    return this.phone.replace(/\D/g, '').length === 10;
  }

  constructor() {
    if (inject(Auth).userToken) this.router.navigateByUrl('/chat');
  }

  async submit() {
    this.error.set('');
    this.busy.set(true);
    try {
      await this.chat.login(this.phone);
      await this.router.navigateByUrl('/chat');
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'Login failed');
    } finally {
      this.busy.set(false);
    }
  }
}

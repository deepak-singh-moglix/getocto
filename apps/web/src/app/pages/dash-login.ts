import { HttpClient } from '@angular/common/http';
import { Component, inject, OnDestroy, OnInit, signal } from '@angular/core';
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
  templateUrl: './dash-login.html',
  styleUrl: './dash-login.scss',
})
export class DashLogin implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(Auth);
  /** Bar heights for the sample chart in the brand panel. */
  readonly bars = [38, 52, 44, 70, 58, 82, 64];
  readonly slots = [0, 1, 2, 3, 4, 5];
  readonly magic = signal(false);
  /** Seconds before "Dobara bhejein" (resend) is offered. */
  readonly wait = signal(0);
  private timer: ReturnType<typeof setInterval> | null = null;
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

  digits(s: string) {
    return s.replace(/\D/g, '');
  }

  /** Keep only digits in the code; log in by itself once all six are there. */
  onCode(v: string) {
    this.code = this.digits(v ?? '').slice(0, 6);
    if (this.code.length === 6 && !this.busy()) void this.verify();
  }

  changeNumber() {
    this.sent.set(false);
    this.code = '';
    this.error.set('');
  }

  async request() {
    this.busy.set(true);
    this.error.set('');
    try {
      await firstValueFrom(this.http.post('/api/dash/otp/request', { phone: this.digits(this.phone) }));
      this.sent.set(true);
      this.code = '';
      this.countdown(30);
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
      const r = await firstValueFrom(this.http.post<TokenResponse>('/api/dash/otp/verify', { phone: this.digits(this.phone), code: this.code }));
      this.auth.dashToken = r.token;
      await this.router.navigateByUrl('/dash');
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'Galat code');
    } finally {
      this.busy.set(false);
    }
  }

  private countdown(seconds: number) {
    this.wait.set(seconds);
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => {
      this.wait.update((n) => n - 1);
      if (this.wait() <= 0 && this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
    }, 1000);
  }

  ngOnDestroy() {
    if (this.timer) clearInterval(this.timer);
  }
}

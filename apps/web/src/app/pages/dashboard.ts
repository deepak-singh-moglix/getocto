import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Auth } from '../auth';
import type { CategoryAmount as Cat, DashSummary as Summary } from '@octo/shared';

/** Flow 7: owner / supervisor web dashboard, opened from WhatsApp. */
@Component({
  selector: 'octo-dashboard',
  imports: [DatePipe, DecimalPipe],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
})
export class Dashboard implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  readonly d = signal<Summary | null>(null);
  readonly error = signal('');
  readonly maxSite = computed(() => Math.max(0, ...(this.d()?.sites ?? []).map((s) => s.spendAll)));

  ngOnInit() {
    this.load();
  }

  async load() {
    try {
      this.d.set(await firstValueFrom(this.http.get<Summary>('/api/dash/summary')));
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'Could not load the dashboard');
    }
  }

  pct(v: number, max: number) {
    return max > 0 ? Math.max(2, Math.round((v / max) * 100)) : 0;
  }

  img(id: string) {
    return `/api/media/${id}?token=${encodeURIComponent(this.auth.dashToken ?? '')}`;
  }

  csvUrl() {
    return `/api/dash/export.csv?token=${encodeURIComponent(this.auth.dashToken ?? '')}`;
  }

  logout() {
    this.auth.dashToken = null;
    this.router.navigateByUrl('/dash/login');
  }
}

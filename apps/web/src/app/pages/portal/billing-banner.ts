import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { BillingView } from '@octo/shared';
import { firstValueFrom } from 'rxjs';

/** A strip at the top of every owner page while a payment is due or access is read-only. */
@Component({
  selector: 'pt-billing-banner',
  imports: [RouterLink],
  template: `
    @if (b(); as b) {
      @if (b.paymentsEnabled && (b.access === 'read_only' || b.status === 'past_due')) {
        <a class="pt-billbar" [class.bad]="b.access === 'read_only'" routerLink="/dash/billing">
          <span>{{ b.access === 'read_only' ? '🔒 Payment overdue: the bot takes no new entries.' : '⚠️ ' + b.headline }}</span>
          <b>Pay now →</b>
        </a>
      }
    }
  `,
  styles: `
    .pt-billbar {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 12px;
      align-items: center;
      justify-content: space-between;
      margin: 0 0 14px;
      padding: 10px 14px;
      border-radius: 12px;
      background: var(--p-warn-soft);
      color: var(--p-warn);
      text-decoration: none;
      font-weight: 600;
      font-size: 13.5px;
    }
    .pt-billbar.bad {
      background: var(--p-bad-soft);
      color: var(--p-bad);
    }
  `,
})
export class PtBillingBanner implements OnInit {
  private readonly http = inject(HttpClient);
  readonly b = signal<BillingView | null>(null);

  async ngOnInit() {
    try {
      this.b.set(await firstValueFrom(this.http.get<BillingView>('/api/dash/billing')));
    } catch {
      // No banner when billing cannot be read; the page itself shows the error.
    }
  }
}

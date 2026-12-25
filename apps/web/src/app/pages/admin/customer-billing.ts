import { Component, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { CustomerBilling, CustomerBillingAction } from '@octo/shared';
import { Auth } from '../../auth';
import { Icon } from '../../ui/icon';
import { InvoiceShare } from '../../ui/invoice-share';
import { inr } from '../../ui/ui.service';
import { AdminApi, shortDate } from './biz';
import { SUB_STATUS } from './billing';

/** One customer's subscription: status, payments, and what the OCTO team can change. */
@Component({
  selector: 'octo-customer-billing',
  imports: [Icon, FormsModule, InvoiceShare],
  template: `
    <section class="o-card">
      <div class="o-card-head">
        <octo-icon name="card" [size]="17" />
        <h3>Subscription</h3>
      </div>
      <div class="o-card-body">
        @if (d(); as d) {
          <p class="line">
            <span [class]="'o-badge ' + (st[d.billing.status].tone || '')">{{ st[d.billing.status].label || d.billing.status }}</span>
            @if (d.billing.access === 'read_only') {
              <span class="o-badge danger">Read-only</span>
            }
          </p>
          <p class="line">{{ d.billing.headline }}</p>
          <p class="line muted">
            {{ d.billing.status === 'free' ? '₹0' : inr(d.billing.amount) + ' + GST' }} / month{{ d.billing.coupon ? ' · coupon ' + d.billing.coupon.code : ''
            }}{{ d.freeReason ? ' · ' + d.freeReason : '' }}
          </p>
          @if (d.razorpaySubscriptionId) {
            <p class="line muted small">Razorpay {{ d.razorpaySubscriptionId }} · {{ d.razorpayStatus }}</p>
          }

          <div class="acts">
            <input class="o-input" [(ngModel)]="code" placeholder="Coupon code" aria-label="Coupon code" />
            <button class="o-btn sm" [disabled]="busy() || !code.trim()" (click)="act({ action: 'coupon', code: code.trim() })">Apply coupon</button>
          </div>
          <div class="acts">
            <input class="o-input num" type="number" min="1" [(ngModel)]="months" placeholder="Months (empty = always)" aria-label="Free months" />
            <button class="o-btn sm" [disabled]="busy()" (click)="act({ action: 'free', months: months || null, reason: 'Free (OCTO team)' })">
              Make free
            </button>
          </div>
          <div class="acts">
            @if (d.billing.status === 'free') {
              <button class="o-btn sm" [disabled]="busy()" (click)="act({ action: 'require_payment' })">Switch to paid</button>
            }
            @if (d.billing.status !== 'cancelled') {
              <button class="o-btn sm danger" [disabled]="busy()" (click)="confirmCancel()">Cancel subscription</button>
            }
          </div>

          @if (d.billing.payments.length) {
            <ul class="pays">
              @for (p of d.billing.payments; track p.id) {
                <li>
                  <span>{{ shortDate(p.createdAt) }}</span><b>{{ inr(p.amount) }}</b
                  ><span [class]="'o-badge ' + (p.status === 'captured' ? 'success' : 'danger')">{{
                    p.status === 'captured' ? 'Paid' : p.status === 'failed' ? 'Failed' : 'Refunded'
                  }}</span>
                  @if (p.status === 'captured') {
                    <octo-invoice-share
                      class="share"
                      [payment]="p"
                      [admin]="true"
                      [pdfUrl]="'/api/admin/customers/' + id() + '/invoices/' + p.id + '.pdf?token=' + adminToken()"
                      [shareUrl]="'/api/admin/customers/' + id() + '/invoices/' + p.id + '/share'"
                    />
                  }
                </li>
              }
            </ul>
          } @else {
            <p class="muted small">No payments yet.</p>
          }
        } @else {
          <p class="muted">{{ error() || 'Loading…' }}</p>
        }
        @if (error() && d()) {
          <p class="err">{{ error() }}</p>
        }
      </div>
    </section>
  `,
  styles: `
    .line {
      margin: 0 0 6px;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      overflow-wrap: anywhere;
    }
    .small {
      font-size: 12px;
    }
    .acts {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 10px;
    }
    .acts .o-input {
      flex: 1 1 140px;
      min-width: 0;
      min-height: 34px;
    }
    .pays {
      list-style: none;
      padding: 0;
      margin: 12px 0 0;
    }
    .pays li {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
      justify-content: space-between;
      padding: 6px 0;
      border-bottom: 1px solid var(--o-line, #eee);
      font-size: 13px;
    }
    .share {
      flex: 1 1 100%;
    }
    .err {
      color: #b91c1c;
      font-size: 13px;
    }
  `,
})
export class CustomerBillingCard {
  readonly id = input.required<string>();
  private readonly api = inject(AdminApi);
  readonly d = signal<CustomerBilling | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly st = SUB_STATUS;
  readonly inr = inr;
  readonly shortDate = shortDate;
  private readonly auth = inject(Auth);
  readonly adminToken = () => encodeURIComponent(this.auth.adminToken ?? '');
  code = '';
  months: number | null = null;

  constructor() {
    effect(() => {
      this.api
        .get<CustomerBilling>(`/customers/${this.id()}/billing`)
        .then((d) => this.d.set(d))
        .catch((e) => this.error.set(e?.error?.message ?? 'Could not load the subscription.'));
    });
  }

  confirmCancel() {
    if (confirm('Cancel this subscription? Auto-pay stops after the paid month; with nothing paid the bot turns read-only now.'))
      return this.act({ action: 'cancel' });
    return undefined;
  }

  async act(body: CustomerBillingAction) {
    this.busy.set(true);
    this.error.set('');
    try {
      this.d.set(await this.api.post<CustomerBilling>(`/customers/${this.id()}/billing`, body));
      this.code = '';
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'That did not work. Try again.');
    } finally {
      this.busy.set(false);
    }
  }
}

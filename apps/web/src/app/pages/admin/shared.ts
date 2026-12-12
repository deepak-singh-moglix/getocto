import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Store } from '../../store';
import { Icon } from '../../ui/icon';

/** Shown when no company exists yet. */
@Component({
  selector: 'octo-empty-company',
  imports: [Icon, RouterLink],
  template: `
    <div class="o-card">
      <div class="o-empty">
        <octo-icon name="building" [size]="32" />
        <b>No company yet</b>
        <p>An owner onboards by messaging OCTO from a new number at <code>/login</code>. For a quick tour, load the demo company.</p>
        <a class="o-btn primary" routerLink="/admin/operations"><octo-icon name="sprout" [size]="16" /> Go to Operations</a>
      </div>
    </div>
  `,
})
export class EmptyCompany {
  readonly store = inject(Store);
}

export const ALERT_LABEL: Record<string, string> = {
  DUPLICATE_BILL: 'Duplicate bill',
  DUPLICATE_UTR: 'Duplicate UTR',
  RATE_SPIKE: 'Rate spike',
  DISPUTE: 'Dispute',
};

export const STATUS_LABEL: Record<string, string> = {
  VERIFIED: 'Verified',
  TAGGED: 'Tagged',
  AUTO_TAGGED: 'Auto-tagged',
  PENDING_TAG: 'Needs tag',
  PENDING_DEALER: 'Awaiting dealer',
  AWAITING_DEALER_PHONE: 'Dealer unknown',
  DISPUTED: 'Disputed',
  DUPLICATE: 'Duplicate',
  IGNORED: 'Ignored',
  ACTIVE: 'Active',
  REVERSED: 'Reversed',
};

export function statusTone(s: string): 'success' | 'warn' | 'danger' | '' {
  if (['VERIFIED', 'TAGGED', 'AUTO_TAGGED', 'ACTIVE'].includes(s)) return 'success';
  if (['PENDING_TAG', 'PENDING_DEALER', 'AWAITING_DEALER_PHONE'].includes(s)) return 'warn';
  if (['DISPUTED', 'DUPLICATE'].includes(s)) return 'danger';
  return '';
}

import { Component, computed, inject, OnInit, signal } from '@angular/core';
import type { DeliveryStats, FailedSend } from '@octo/shared';
import { Icon } from '../../ui/icon';
import { dateTime } from '../../ui/ui.service';
import { AdminApi } from './biz';

/** Meta error codes we see most, in plain words. */
const META_ERRORS: Record<string, string> = {
  '131026': 'Number is not on WhatsApp, or cannot receive this message.',
  '131047': 'More than 24 hours since they last wrote, and no template was used.',
  '131042': 'Payment problem on the WhatsApp Business account.',
  '131049': 'Meta held back this message to keep engagement healthy. Try later.',
  '131056': 'Too many messages to this number in a short time.',
  '132000': 'Template variable count does not match the approved template.',
  '132001': 'Template not approved yet, or wrong name or language.',
  '132012': 'Template variables in the wrong format.',
  '132015': 'Template is paused by Meta for low quality.',
  '132016': 'Template is disabled by Meta.',
};

@Component({
  selector: 'octo-failed-sends',
  imports: [Icon],
  templateUrl: './failed-sends.html',
  styleUrl: './failed-sends.scss',
})
export class FailedSendsPage implements OnInit {
  private readonly api = inject(AdminApi);
  readonly dt = dateTime;
  readonly ranges = [1, 7, 30];
  readonly days = signal(7);
  readonly rows = signal<FailedSend[] | null>(null);
  readonly stats = signal<DeliveryStats | null>(null);
  readonly error = signal<string | null>(null);
  readonly people = computed(() => new Set((this.rows() ?? []).map((r) => r.phone)).size);
  readonly templates = computed(() => (this.rows() ?? []).filter((r) => r.template).length);

  ngOnInit() {
    this.load(7);
  }

  async load(days: number) {
    this.days.set(days);
    this.rows.set(null);
    this.stats.set(null);
    this.error.set(null);
    try {
      const [rows, stats] = await Promise.all([
        this.api.get<FailedSend[]>(`/failed-sends?days=${days}`),
        this.api.get<DeliveryStats>(`/delivery-stats?days=${days}`),
      ]);
      this.rows.set(rows);
      this.stats.set(stats);
    } catch (e: any) {
      this.error.set(e?.error?.message ?? e?.message ?? 'Request failed');
    }
  }

  /** Share of the total, as a whole percent. */
  pct(n: number, total: number) {
    return total ? `${Math.round((n / total) * 100)}%` : '–';
  }

  /** Plain-words reason for a Meta error code in the message. */
  hint(error: string | null) {
    const code = error?.match(/\b(13\d{4})\b/)?.[1];
    return code ? (META_ERRORS[code] ?? null) : null;
  }
}

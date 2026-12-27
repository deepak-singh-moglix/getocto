import { Component, computed, inject, OnInit, signal } from '@angular/core';
import type { FailedSend } from '@octo/shared';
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
  template: `
    <div class="o-page">
      <div class="o-page-head">
        <div>
          <h1>Failed sends</h1>
          <p>Messages that did not reach the person: OCTO could not send them, or WhatsApp reported them failed.</p>
        </div>
        <div class="o-seg">
          @for (d of ranges; track d) {
            <button [class.on]="days() === d" (click)="load(d)">{{ d === 1 ? '24 hours' : d + ' days' }}</button>
          }
        </div>
      </div>

      @if (rows(); as rows) {
        @if (rows.length) {
          <div class="o-grid kpi">
            <div class="o-card o-kpi">
              <span class="label">Failed</span><span class="value">{{ rows.length }}</span>
            </div>
            <div class="o-card o-kpi">
              <span class="label">People</span><span class="value">{{ people() }}</span>
            </div>
            <div class="o-card o-kpi">
              <span class="label">Templates</span><span class="value">{{ templates() }}</span>
            </div>
          </div>
        }
        <section class="o-card">
          <div class="o-card-head">
            <octo-icon name="alert" [size]="17" />
            <h3>Latest first</h3>
          </div>
          <div class="o-list">
            @for (r of rows; track r.id) {
              <div class="row">
                <span class="ic"><octo-icon [name]="r.template ? 'whatsapp' : 'chat'" [size]="18" /></span>
                <div class="body">
                  <div class="top">
                    <b>{{ r.template ?? r.type }}</b>
                    <span class="o-muted small">{{ dt(r.createdAt) }}</span>
                  </div>
                  <div class="who">
                    {{ r.phone }}<span class="o-muted">{{ r.companies.length ? ' · ' + r.companies.join(', ') : '' }} · {{ r.channel }}</span>
                  </div>
                  @if (hint(r.error); as h) {
                    <div class="hint">{{ h }}</div>
                  }
                  <div class="err">{{ r.error ?? 'No reason given' }}</div>
                  @if (r.text) {
                    <div class="msg">{{ r.text }}</div>
                  }
                </div>
              </div>
            } @empty {
              <div class="o-empty">
                <octo-icon name="check" [size]="28" /><b>Nothing failed</b>
                <p>Every message in the last {{ days() }} days went out.</p>
              </div>
            }
          </div>
        </section>
      } @else if (error()) {
        <div class="o-card o-empty">
          <b>Could not load</b>
          <p>{{ error() }}</p>
        </div>
      } @else {
        <div class="o-card"><div class="o-skel" style="height:240px;margin:16px"></div></div>
      }
    </div>
  `,
  styles: `
    .o-page-head {
      flex-wrap: wrap;
      gap: 12px;
    }
    .o-seg {
      flex-wrap: wrap;
      max-width: 100%;
    }
    .row {
      display: flex;
      gap: 14px;
      align-items: flex-start;
    }
    .ic {
      width: 36px;
      height: 36px;
      border-radius: 9px;
      display: grid;
      place-items: center;
      background: var(--o-danger-soft);
      color: var(--o-danger-ink);
      flex: none;
    }
    .body {
      flex: 1;
      min-width: 0;
      display: grid;
      gap: 3px;
    }
    .top {
      display: flex;
      gap: 10px;
      align-items: baseline;
      justify-content: space-between;
      flex-wrap: wrap;
    }
    .top b,
    .who,
    .err,
    .msg {
      overflow-wrap: anywhere;
    }
    .who {
      font-size: 13px;
    }
    .hint {
      font-size: 13.5px;
      color: var(--o-danger-ink);
    }
    .err {
      font-family: ui-monospace, monospace;
      font-size: 12px;
      color: var(--o-text-2);
    }
    .msg {
      color: var(--o-text-2);
      font-size: 13px;
      white-space: pre-line;
      display: -webkit-box;
      -webkit-line-clamp: 3;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .small {
      font-size: 12px;
      white-space: nowrap;
    }
  `,
})
export class FailedSendsPage implements OnInit {
  private readonly api = inject(AdminApi);
  readonly dt = dateTime;
  readonly ranges = [1, 7, 30];
  readonly days = signal(7);
  readonly rows = signal<FailedSend[] | null>(null);
  readonly error = signal<string | null>(null);
  readonly people = computed(() => new Set((this.rows() ?? []).map((r) => r.phone)).size);
  readonly templates = computed(() => (this.rows() ?? []).filter((r) => r.template).length);

  ngOnInit() {
    this.load(7);
  }

  async load(days: number) {
    this.days.set(days);
    this.rows.set(null);
    this.error.set(null);
    try {
      this.rows.set(await this.api.get<FailedSend[]>(`/failed-sends?days=${days}`));
    } catch (e: any) {
      this.error.set(e?.error?.message ?? e?.message ?? 'Request failed');
    }
  }

  /** Plain-words reason for a Meta error code in the message. */
  hint(error: string | null) {
    const code = error?.match(/\b(13\d{4})\b/)?.[1];
    return code ? (META_ERRORS[code] ?? null) : null;
  }
}

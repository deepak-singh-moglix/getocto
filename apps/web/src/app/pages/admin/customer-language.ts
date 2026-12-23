import { Component, effect, inject, input, signal } from '@angular/core';
import type { CustomerLanguages } from '@octo/shared';
import { Icon } from '../../ui/icon';
import { AdminApi } from './biz';

type Choice = 'hinglish' | 'en' | '';

/** The bot's WhatsApp reply language for one customer: the company default and each person's own. */
@Component({
  selector: 'octo-customer-language',
  imports: [Icon],
  template: `
    <section class="o-card">
      <div class="o-card-head">
        <octo-icon name="whatsapp" [size]="17" />
        <h3>Reply language</h3>
      </div>
      <div class="o-card-body">
        @if (d(); as d) {
          <label class="row">
            <span>Company default</span>
            <select class="o-input" [value]="d.team" [disabled]="busy()" (change)="setTeam($any($event.target).value)" aria-label="Company default language">
              <option value="hinglish">Hinglish</option>
              <option value="en">English</option>
            </select>
          </label>
          @for (p of d.people; track p.id) {
            <label class="row">
              <span
                >{{ p.name }} <small class="muted">{{ p.role === 'OWNER' ? 'Owner' : 'Supervisor' }}</small></span
              >
              <select
                class="o-input"
                [value]="p.language ?? ''"
                [disabled]="busy()"
                (change)="setPerson(p.id, $any($event.target).value)"
                [attr.aria-label]="p.name + ' language'"
              >
                <option value="">Company default</option>
                <option value="hinglish">Hinglish</option>
                <option value="en">English</option>
              </select>
            </label>
          }
          <p class="muted note">People can also switch on WhatsApp by typing "English" or "Hinglish". Groups use the company default.</p>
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
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px 12px;
      padding: 6px 0;
      border-bottom: 1px solid var(--o-line, #eee);
    }
    .row span {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .row select {
      width: auto;
      min-width: min(160px, 100%);
      min-height: 36px;
    }
    .note {
      font-size: 12px;
      margin: 10px 0 0;
    }
    .err {
      color: #b91c1c;
      font-size: 13px;
    }
  `,
})
export class CustomerLanguage {
  readonly id = input.required<string>();
  private readonly api = inject(AdminApi);
  readonly d = signal<CustomerLanguages | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');

  constructor() {
    effect(() => {
      const id = this.id();
      this.api
        .get<CustomerLanguages>(`/customers/${id}/language`)
        .then((d) => this.d.set(d))
        .catch((e) => this.error.set(e?.error?.message ?? 'Could not load the language settings.'));
    });
  }

  setTeam(team: Choice) {
    return this.save({ team });
  }

  setPerson(userId: string, language: Choice) {
    return this.save({ userId, language: language || null });
  }

  private async save(body: Record<string, unknown>) {
    this.busy.set(true);
    this.error.set('');
    try {
      this.d.set(await this.api.post<CustomerLanguages>(`/customers/${this.id()}/language`, body));
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'Could not save. Try again.');
    } finally {
      this.busy.set(false);
    }
  }
}

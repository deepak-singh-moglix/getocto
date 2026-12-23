import { Component, inject, OnInit, signal } from '@angular/core';
import type { LanguageSettings, ReplyLanguage } from '@octo/shared';
import { Portal } from './portal';

/** Which language OCTO replies in on WhatsApp: the person's own, and (owner) the team default. */
@Component({
  selector: 'pt-language',
  template: `
    <section class="card lang">
      <h2>🌐 WhatsApp reply language</h2>
      @if (s(); as s) {
        <div class="row">
          <span class="rl">My chat</span>
          <div class="seg" role="group" aria-label="My reply language">
            <button type="button" [class.on]="s.mine === null" [disabled]="busy()" (click)="save({ mine: null })">Team default</button>
            @for (l of langs; track l.id) {
              <button type="button" [class.on]="s.mine === l.id" [disabled]="busy()" (click)="save({ mine: l.id })">{{ l.label }}</button>
            }
          </div>
        </div>
        @if (s.canSetTeam) {
          <div class="row">
            <span class="rl">Team default</span>
            <div class="seg" role="group" aria-label="Team reply language">
              @for (l of langs; track l.id) {
                <button type="button" [class.on]="s.team === l.id" [disabled]="busy()" (click)="save({ team: l.id })">{{ l.label }}</button>
              }
            </div>
          </div>
        }
        <p class="small muted">
          Replies, menus and PDFs follow this. Anyone can still type in English or Hinglish, and can also switch by typing "English" or "Hinglish" on WhatsApp.
          Groups use the team default.
        </p>
      } @else {
        <p class="small muted">{{ error() || 'Loading…' }}</p>
      }
      @if (error() && s()) {
        <p class="err">{{ error() }}</p>
      }
    </section>
  `,
  styles: `
    .lang .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 14px;
      margin: 10px 0;
    }
    .lang .rl {
      font-weight: 600;
      min-width: min(120px, 100%);
    }
    .lang .seg button {
      min-height: 36px;
    }
  `,
})
export class PtLanguage implements OnInit {
  readonly p = inject(Portal);
  readonly s = signal<LanguageSettings | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly langs: { id: ReplyLanguage; label: string }[] = [
    { id: 'en', label: 'English' },
    { id: 'hinglish', label: 'Hinglish' },
  ];

  async ngOnInit() {
    try {
      this.s.set(await this.p.get<LanguageSettings>('/settings/language', false));
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'Could not load the language setting.');
    }
  }

  async save(change: { mine?: ReplyLanguage | null; team?: ReplyLanguage }) {
    this.busy.set(true);
    this.error.set('');
    try {
      this.s.set(await this.p.post<LanguageSettings>('/settings/language', change));
    } catch (e: any) {
      this.error.set(e?.error?.message ?? 'Could not change the language. Try again.');
    } finally {
      this.busy.set(false);
    }
  }
}

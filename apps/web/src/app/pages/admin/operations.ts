import { Component, computed, inject, signal } from '@angular/core';
import { Store } from '../../store';
import { Icon } from '../../ui/icon';
import { Ui } from '../../ui/ui.service';

type Job = 'haazri-prompt' | 'progress-prompt' | 'pending-upi' | 'daily-summary' | 'rental-nudge';

@Component({
  selector: 'octo-operations',
  imports: [Icon],
  template: `
    <div class="o-page">
      <div class="o-page-head">
        <div>
          <h1>Tools</h1>
          <p>System status, scheduled jobs, WhatsApp policy and demo data.</p>
        </div>
      </div>

      <section class="o-card">
        <div class="o-card-head">
          <octo-icon name="activity" [size]="17" />
          <h3>System status</h3>
        </div>
        <div class="status-grid">
          <div class="stat">
            <span class="k">Live updates</span>
            <span class="o-badge" [class.success]="store.connected()" [class.danger]="!store.connected()"
              ><span class="o-dot"></span>{{ store.connected() ? 'Connected' : 'Reconnecting' }}</span
            >
          </div>
          <div class="stat">
            <span class="k">AI reader</span>
            <span class="o-badge" [class.success]="cloudAi()" [class.warn]="!cloudAi()">{{ store.info()?.aiEngine ?? '…' }}</span>
            <span class="hint">{{
              cloudAi()
                ? store.info()?.aiReadsImages
                  ? 'Reads text, voice and photos'
                  : 'Reads text and voice; photos need a caption'
                : 'Offline rule-based reader. Set LLM_API_KEY.'
            }}</span>
          </div>
          <div class="stat">
            <span class="k">WhatsApp Cloud API</span>
            <span class="o-badge" [class.success]="store.info()?.whatsapp" [class.warn]="!store.info()?.whatsapp">{{
              store.info()?.whatsapp ? 'Configured' : 'Web simulator only'
            }}</span>
            <span class="hint">{{ store.info()?.whatsapp ? 'Webhook at /api/whatsapp/webhook' : 'Set WA_PHONE_NUMBER_ID and WA_ACCESS_TOKEN' }}</span>
          </div>
          <div class="stat">
            <span class="k">Business date (IST)</span>
            <span class="v">{{ store.info()?.today ?? '…' }}</span>
          </div>
        </div>
      </section>

      <div class="o-grid two">
        <section class="o-card">
          <div class="o-card-head">
            <octo-icon name="clock" [size]="17" />
            <h3>Scheduled jobs</h3>
            <span class="o-sub">Run automatically, Asia/Kolkata</span>
          </div>
          <div class="o-list">
            @for (j of jobs; track j.id) {
              <div class="job">
                <span class="when">{{ j.time }}</span>
                <div class="body">
                  <b>{{ j.title }}</b><span class="o-muted">{{ j.desc }}</span>
                </div>
                <button class="o-btn sm" (click)="run(j.id, j.title)" [disabled]="running() === j.id || !store.companyId()">
                  <octo-icon name="play" [size]="13" /> {{ running() === j.id ? 'Running…' : 'Run now' }}
                </button>
              </div>
            }
          </div>
        </section>

        <section class="o-card">
          <div class="o-card-head">
            <octo-icon name="whatsapp" [size]="17" />
            <h3>WhatsApp policy</h3>
          </div>
          <div class="o-card-body stack">
            <p class="o-muted">
              Inside 24 hours of a user's last message OCTO replies free-form. Outside it, only pre-approved <b>templates</b> can be sent (amber border in the
              chat). A reply re-opens the window.
            </p>
            <div class="row">
              <select class="o-select grow" [value]="expirePhone()" (change)="expirePhone.set($any($event.target).value)">
                <option value="">Choose a person…</option>
                @for (p of openWindows(); track p.phone) {
                  <option [value]="p.phone">{{ p.name }} (+{{ p.phone }})</option>
                }
              </select>
              <button class="o-btn" [disabled]="!expirePhone()" (click)="expire()"><octo-icon name="timer" [size]="15" /> Close window</button>
            </div>
            <span class="hint">Simulates the last message arriving 25 h ago, to test template fallback. {{ openWindows().length }} open window(s).</span>
          </div>
        </section>

        <section class="o-card">
          <div class="o-card-head">
            <octo-icon name="whatsapp" [size]="17" />
            <h3>WhatsApp site group</h3>
            <span class="o-sub">Groups API · max 8 people</span>
          </div>
          <div class="o-card-body stack">
            <p class="o-muted">
              Creates a real WhatsApp group owned by the OCTO number for <b>{{ store.company()?.name ?? '—' }}</b>. Meta sends the group id and invite link by
              webhook; share the link with the team. Needs an Official Business Account and the <code>group_lifecycle_update</code> webhook field.
            </p>
            <div class="row">
              <input
                class="o-input grow"
                placeholder="Group name, e.g. Jhatikara Site Team"
                [value]="waName()"
                (input)="waName.set($any($event.target).value)"
              />
              <select class="o-select" [value]="waSite()" (change)="waSite.set($any($event.target).value)">
                <option value="">No fixed site</option>
                @for (s of companySites(); track s) {
                  <option [value]="s">{{ s }}</option>
                }
              </select>
              <button class="o-btn" [disabled]="!waName().trim() || busy() || !store.info()?.whatsapp" (click)="createWaGroup()">
                <octo-icon name="play" [size]="15" /> Create
              </button>
            </div>
            @if (!store.info()?.whatsapp) {
              <span class="hint">WhatsApp is not configured on this server.</span>
            }
            @for (g of waGroups(); track g.phone) {
              <span class="hint"
                >• {{ g.name }} — {{ g.inviteLink ? g.inviteLink : g.externalId ? 'ready (fetch link in Conversations)' : 'waiting for Meta webhook…' }}</span
              >
            }
          </div>
        </section>

        <section class="o-card">
          <div class="o-card-head">
            <octo-icon name="eye" [size]="17" />
            <h3>Display</h3>
          </div>
          <div class="o-card-body stack">
            <label class="toggle">
              <input type="checkbox" [checked]="store.showBrain()" (change)="store.toggleBrain()" />
              <span class="sw"></span>
              <span><b>Show AI interpretation</b><span class="hint block">Adds the parsed intent and amounts under each message in Conversations.</span></span>
            </label>
            <label class="toggle">
              <input type="checkbox" [checked]="ui.theme() === 'dark'" (change)="ui.toggleTheme()" />
              <span class="sw"></span>
              <span><b>Dark mode</b><span class="hint block">Saved on this browser.</span></span>
            </label>
          </div>
        </section>

        <section class="o-card danger-zone">
          <div class="o-card-head">
            <octo-icon name="database" [size]="17" />
            <h3>Demo data</h3>
            <span class="o-sub">Disabled in production unless DEV_TOOLS=true</span>
          </div>
          <div class="o-card-body stack">
            <p class="o-muted">
              The demo creates <b>Marbella Infra</b>: owner Harshit, sites Jhatikara and Sector 57, engineers Sunil and Vikas, dealers Rakesh Traders and Shiv
              Shakti.
            </p>
            <div class="row">
              <button class="o-btn primary" (click)="seed()" [disabled]="busy()"><octo-icon name="sprout" [size]="16" /> Load demo company</button>
              <button class="o-btn danger" (click)="reset()" [disabled]="busy()"><octo-icon name="trash" [size]="16" /> Erase all data</button>
            </div>
          </div>
        </section>
      </div>

      <section class="o-card">
        <div class="o-card-head">
          <octo-icon name="play" [size]="17" />
          <h3>Walkthrough script</h3>
          <span class="o-sub">Open each person with “Chat as” from People & sites</span>
        </div>
        <ol class="script">
          <li><b>Harshit</b> “Sunil ko 20000 diye Jhatikara ke liye”</li>
          <li><b>Sunil</b> voice note “Aaj 5 beldar aaye 3000 rupaye, aur 800 ka JCB diesel laga”, then “3000 nahi 3500 tha”</li>
          <li><b>Harshit</b> sends the sample UPI screenshot → run the 7 PM unknown-payee job → tag Material · Jhatikara → “Sariya Dealer”</li>
          <li><b>Harshit</b> sends the sample UPI again (same payee) → auto-tagged</li>
          <li><b>Sunil</b> sends the sample challan → <b>Rakesh Traders</b> taps Confirm</li>
          <li>Run the 6 PM job → <b>Sunil</b> sends progress and two site photos</li>
          <li><b>Harshit</b> “Report” → PDF summary</li>
        </ol>
      </section>
    </div>
  `,
  styles: `
    .status-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr));
    }
    .stat {
      padding: 16px 18px;
      display: grid;
      gap: 6px;
      justify-items: start;
      border-right: 1px solid var(--o-border);
    }
    .stat:last-child {
      border-right: 0;
    }
    .k {
      font-size: 12px;
      color: var(--o-text-2);
      font-weight: 500;
    }
    .v {
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    .hint {
      font-size: 12px;
      color: var(--o-text-3);
    }
    .hint.block {
      display: block;
      font-weight: 400;
    }
    .job {
      display: flex;
      align-items: center;
      gap: 14px;
    }
    .when {
      font-family: var(--o-mono);
      font-size: 12px;
      font-weight: 600;
      color: var(--o-primary-ink);
      background: var(--o-primary-soft);
      padding: 4px 8px;
      border-radius: 6px;
      white-space: nowrap;
    }
    .job .body {
      flex: 1;
      display: grid;
      font-size: 13.5px;
    }
    .job .body .o-muted {
      font-size: 12.5px;
    }
    .stack {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 12px;
    }
    .stack p {
      margin: 0;
      font-size: 13.5px;
    }
    .row {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    .grow {
      flex: 1;
      min-width: min(180px, 100%);
    }
    .toggle {
      display: flex;
      gap: 12px;
      align-items: flex-start;
      cursor: pointer;
      font-size: 13.5px;
    }
    .toggle input {
      position: absolute;
      opacity: 0;
      pointer-events: none;
    }
    .sw {
      width: 36px;
      height: 20px;
      border-radius: 10px;
      background: var(--o-border-strong);
      position: relative;
      flex: none;
      margin-top: 1px;
      transition: background 0.15s;
    }
    .sw::after {
      content: '';
      position: absolute;
      top: 2px;
      left: 2px;
      width: 16px;
      height: 16px;
      border-radius: 50%;
      background: #fff;
      transition: transform 0.15s;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
    }
    .toggle input:checked + .sw {
      background: var(--o-primary);
    }
    .toggle input:checked + .sw::after {
      transform: translateX(16px);
    }
    .toggle input:focus-visible + .sw {
      outline: 2px solid var(--o-primary);
      outline-offset: 2px;
    }
    .danger-zone {
      border-color: color-mix(in srgb, var(--o-danger) 35%, var(--o-border));
    }
    .script {
      margin: 0;
      padding: 14px 18px 16px 38px;
      display: grid;
      gap: 8px;
      font-size: 13.5px;
      color: var(--o-text-2);
    }
    .script b {
      color: var(--o-text);
    }
  `,
})
export class OperationsPage {
  readonly store = inject(Store);
  readonly ui = inject(Ui);
  readonly running = signal<Job | null>(null);
  readonly busy = signal(false);
  readonly expirePhone = signal('');
  readonly waName = signal('');
  readonly waSite = signal('');
  readonly companySites = computed(() => this.store.people().find((p) => p.role === 'OWNER' && p.companyId === this.store.companyId())?.sites ?? []);
  readonly waGroups = computed(() =>
    this.store.people().filter((p) => p.role === 'GROUP' && p.channel === 'whatsapp' && p.companyId === this.store.companyId()),
  );

  async createWaGroup() {
    await this.guarded(() => this.store.createWhatsAppGroup(this.waName().trim(), this.waSite() || null), 'WhatsApp group requested — waiting for Meta');
    this.waName.set('');
  }
  readonly cloudAi = computed(() => {
    const e = this.store.info()?.aiEngine;
    return !!e && e !== 'heuristic';
  });
  readonly openWindows = computed(() => this.store.people().filter((p) => this.store.windowOpen(p.phone)));

  readonly jobs: { id: Job; time: string; title: string; desc: string }[] = [
    {
      id: 'haazri-prompt',
      time: '9:00 AM',
      title: 'Haazri (attendance) prompt',
      desc: 'Asks each site engineer for the labour group photo and live location.',
    },
    { id: 'progress-prompt', time: '6:00 PM', title: 'Progress & labour prompt', desc: 'Asks each site engineer for work done, labour count and photos.' },
    { id: 'pending-upi', time: '7:00 PM', title: 'Unknown-payee question', desc: 'Asks the owner to tag UPI payments OCTO could not match.' },
    { id: 'rental-nudge', time: 'Mon 10 AM', title: 'Rental clock nudge', desc: 'Tells the owner what each hired item (shuttering, mixer…) has accrued.' },
    { id: 'daily-summary', time: '7:00 PM', title: 'Malik Summary PDF', desc: 'Sends the owner the day’s spend, cash in hand and deliveries.' },
  ];

  async run(job: Job, title: string) {
    this.running.set(job);
    try {
      const r = await this.store.runJob(job);
      this.ui.notify(`${title}: ${r.sent} message${r.sent === 1 ? '' : 's'} sent`);
    } catch (e: any) {
      this.ui.notify(`${title} failed: ${e?.error?.message ?? e.message}`, true);
    } finally {
      this.running.set(null);
    }
  }

  async expire() {
    const p = this.store.people().find((x) => x.phone === this.expirePhone());
    await this.store.expireWindow(this.expirePhone());
    this.expirePhone.set('');
    this.ui.notify(`24h window closed for ${p?.name ?? 'user'}`);
  }

  async seed() {
    const ok = await this.ui.confirm({
      title: 'Load demo company?',
      message: 'This erases everything in the current database, then creates Marbella Infra with its people and sites.',
      confirmLabel: 'Erase and load demo',
      danger: true,
    });
    if (!ok) return;
    await this.guarded(() => this.store.seed(), 'Demo company loaded');
  }

  async reset() {
    const ok = await this.ui.confirm({
      title: 'Erase all data?',
      message: 'Deletes every company, ledger entry, payment, delivery and conversation in this database. This cannot be undone.',
      confirmLabel: 'Erase everything',
      danger: true,
    });
    if (!ok) return;
    await this.guarded(() => this.store.reset(), 'All data erased');
  }

  private async guarded(fn: () => Promise<unknown>, done: string) {
    this.busy.set(true);
    try {
      await fn();
      this.ui.notify(done);
    } catch (e: any) {
      this.ui.notify(e?.error?.message ?? 'Action failed', true);
    } finally {
      this.busy.set(false);
    }
  }
}

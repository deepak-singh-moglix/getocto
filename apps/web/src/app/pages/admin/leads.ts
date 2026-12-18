import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Icon } from '../../ui/icon';
import { downloadCsv, Ui } from '../../ui/ui.service';
import { AdminApi, ago, CustomerRow, Lead, LEAD_LABEL, LEAD_STATUSES, LEAD_TONE, LeadActivity, LeadStatus, shortDate } from './biz';

type View = '' | LeadStatus | 'due';
const KIND_ICON: Record<LeadActivity['kind'], string> = {
  CREATED: 'sprout',
  NOTE: 'ledger',
  CALL: 'whatsapp',
  STATUS: 'arrow',
  FOLLOW_UP: 'calendar',
  CONVERTED: 'check',
};

/** The sales pipeline: every demo request, its status, follow-up date and a timeline of what happened. */
@Component({
  selector: 'octo-leads',
  imports: [Icon, FormsModule, RouterLink],
  template: `
    <div class="o-page" [class.no-anim]="!!sel()">
      <div class="o-page-head">
        <div>
          <h1>Leads</h1>
          <p>Demo requests from the website and leads the team adds. Log every call and set the next follow-up.</p>
        </div>
        <div class="o-actions">
          <input
            class="o-input"
            type="search"
            placeholder="Search name, phone, company, city"
            [ngModel]="q()"
            (ngModelChange)="q.set($event)"
            aria-label="Search leads"
          />
          <button class="o-btn" (click)="exportCsv()"><octo-icon name="download" [size]="16" /> CSV</button>
          <button class="o-btn primary" (click)="openAdd()"><octo-icon name="user" [size]="16" /> Add lead</button>
        </div>
      </div>

      <div class="o-seg wrap" role="tablist">
        @for (f of views; track f.id) {
          <button [class.on]="view() === f.id" (click)="setView(f.id)">
            {{ f.label }} <span class="n">{{ count(f.id) }}</span>
          </button>
        }
      </div>

      <div class="layout" [class.has-detail]="!!sel()">
        <section class="o-card">
          @if (loaded()) {
            <div class="o-table-wrap">
              <table class="o-table">
                <thead>
                  <tr>
                    <th>Lead</th>
                    <th>Company · City</th>
                    <th>Sites</th>
                    <th>Status</th>
                    <th>Follow-up</th>
                    <th>Last update</th>
                  </tr>
                </thead>
                <tbody>
                  @for (l of filtered(); track l._id) {
                    <tr class="click" [class.sel]="sel()?._id === l._id" (click)="open(l._id)">
                      <td>
                        <b>{{ l.name }}</b><span class="sub">+{{ l.phone }}</span>
                      </td>
                      <td>{{ join(l.company, l.city) }}</td>
                      <td>{{ l.sites || '–' }}</td>
                      <td>
                        <span class="o-badge {{ tone[l.status] }}">{{ label[l.status] }}</span>
                      </td>
                      <td class="nowrap" [class.due]="isDue(l)">{{ l.followUpAt ? shortDate(l.followUpAt) : '–' }}</td>
                      <td class="muted nowrap">{{ ago(l.updatedAt) }}</td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="6">
                        <div class="o-empty">
                          <octo-icon name="user" [size]="26" /><b>No leads here</b>
                          <p>Website demo requests and leads you add show up here.</p>
                        </div>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <div class="o-skel" style="height:280px;margin:16px"></div>
          }
        </section>

        @if (sel(); as l) {
          <aside class="o-card detail">
            <div class="o-card-head">
              <h3>{{ l.name }}</h3>
              <button class="o-btn ghost icon o-right" title="Close" (click)="close()"><octo-icon name="x" [size]="17" /></button>
            </div>
            <div class="o-card-body grid">
              <div class="contact">
                <a class="o-btn sm" [href]="'https://wa.me/' + l.phone" target="_blank" rel="noopener"><octo-icon name="whatsapp" [size]="15" /> WhatsApp</a>
                <a class="o-btn sm" [href]="'tel:+' + l.phone"><octo-icon name="user" [size]="15" /> Call +{{ l.phone }}</a>
              </div>
              <dl>
                @if (l.company) {
                  <dt>Company</dt>
                  <dd>{{ l.company }}</dd>
                }
                @if (l.city) {
                  <dt>City</dt>
                  <dd>{{ l.city }}</dd>
                }
                @if (l.sites) {
                  <dt>Sites</dt>
                  <dd>{{ l.sites }}</dd>
                }
                @if (l.role) {
                  <dt>Role</dt>
                  <dd>{{ l.role }}</dd>
                }
                <dt>Source</dt>
                <dd>
                  {{ l.source || '–' }}
                  @if (utm(l)) {
                    <span class="sub">{{ utm(l) }}</span>
                  }
                </dd>
                <dt>Received</dt>
                <dd>{{ shortDate(l.createdAt) }}</dd>
                @if (l.message) {
                  <dt>Message</dt>
                  <dd class="msg">{{ l.message }}</dd>
                }
              </dl>

              <div class="row2">
                <label
                  >Status
                  <select class="o-select" [ngModel]="l.status" (ngModelChange)="patch(l, { status: $event })">
                    @for (st of statuses; track st) {
                      <option [value]="st">{{ label[st] }}</option>
                    }
                  </select>
                </label>
                <label
                  >Next follow-up
                  <input class="o-input" type="date" [ngModel]="dateVal(l.followUpAt)" (ngModelChange)="patch(l, { followUpAt: $event || null })" />
                </label>
              </div>
              <div class="quick">
                <button class="o-btn sm ghost" (click)="followIn(l, 1)">Tomorrow</button>
                <button class="o-btn sm ghost" (click)="followIn(l, 3)">In 3 days</button>
                <button class="o-btn sm ghost" (click)="followIn(l, 7)">Next week</button>
                @if (l.followUpAt) {
                  <button class="o-btn sm ghost" (click)="patch(l, { followUpAt: null })">Clear</button>
                }
              </div>

              <div class="log">
                <textarea class="o-input" rows="3" placeholder="What happened? e.g. Called, wants demo Monday 11 AM" [(ngModel)]="note"></textarea>
                <div class="quick">
                  <button class="o-btn sm primary" [disabled]="!note.trim() || busy()" (click)="log(l, 'CALL')">
                    <octo-icon name="whatsapp" [size]="15" /> Log call
                  </button>
                  <button class="o-btn sm" [disabled]="!note.trim() || busy()" (click)="log(l, 'NOTE')">Add note</button>
                </div>
              </div>

              @if (l.companyId) {
                <a class="o-btn sm" [routerLink]="['/admin/customers', l.companyId]"><octo-icon name="building" [size]="15" /> Open customer</a>
              } @else if (l.status !== 'LOST') {
                <div class="convert">
                  <select class="o-select" [(ngModel)]="convertTo" aria-label="Customer">
                    <option value="">Match by phone</option>
                    @for (c of customers(); track c.id) {
                      <option [value]="c.id">{{ c.name }}</option>
                    }
                  </select>
                  <button class="o-btn sm" [disabled]="busy()" (click)="convert(l)"><octo-icon name="check" [size]="15" /> Convert to customer</button>
                </div>
              }

              <div class="mini-title">Timeline</div>
              <ol class="timeline">
                @for (a of timeline(l); track $index) {
                  <li>
                    <span class="ic {{ a.kind }}"><octo-icon [name]="kindIcon[a.kind]" [size]="13" /></span>
                    <div>
                      <span>{{ a.text }}</span><span class="o-muted small">{{ ago(a.at) }} · {{ a.by }}</span>
                    </div>
                  </li>
                }
              </ol>
            </div>
          </aside>
        }
      </div>
    </div>

    @if (adding()) {
      <div class="o-modal-backdrop" (click)="adding.set(false)">
        <form class="o-modal add" (click)="$event.stopPropagation()" (ngSubmit)="add()">
          <h3>Add a lead</h3>
          <div class="row2">
            <label>Name<input class="o-input" name="name" [(ngModel)]="form.name" required /></label>
            <label>Mobile<input class="o-input" name="phone" [(ngModel)]="form.phone" required inputmode="numeric" /></label>
          </div>
          <div class="row2">
            <label>Company<input class="o-input" name="company" [(ngModel)]="form.company" /></label>
            <label>City<input class="o-input" name="city" [(ngModel)]="form.city" /></label>
          </div>
          <div class="row2">
            <label>Sites<input class="o-input" name="sites" [(ngModel)]="form.sites" placeholder="e.g. 3–5" /></label>
            <label>Source<input class="o-input" name="source" [(ngModel)]="form.source" placeholder="Referral, call, event…" /></label>
          </div>
          <label>Notes<textarea class="o-input" name="message" rows="2" [(ngModel)]="form.message"></textarea></label>
          @if (formError()) {
            <p class="err">{{ formError() }}</p>
          }
          <div class="o-actions">
            <button type="button" class="o-btn" (click)="adding.set(false)">Cancel</button>
            <button class="o-btn primary" [disabled]="busy()">Add lead</button>
          </div>
        </form>
      </div>
    }
  `,
  styles: `
    .o-page.no-anim {
      animation: none;
      transform: none;
    }
    .o-seg.wrap {
      flex-wrap: wrap;
      justify-self: start;
    }
    .o-seg .n {
      opacity: 0.6;
      margin-left: 4px;
      font-variant-numeric: tabular-nums;
    }
    .o-actions .o-input[type='search'] {
      width: 270px;
    }
    .layout {
      display: grid;
      gap: 18px;
      grid-template-columns: minmax(0, 1fr);
      align-items: start;
    }
    .layout.has-detail {
      grid-template-columns: minmax(0, 1fr) 400px;
    }
    tr.click {
      cursor: pointer;
    }
    tr.sel td {
      background: var(--o-primary-soft);
    }
    .sub {
      display: block;
      color: var(--o-text-3);
      font-size: 12px;
      margin-top: 2px;
    }
    td.due {
      color: var(--o-warn-ink);
      font-weight: 650;
    }
    .detail {
      position: sticky;
      top: 0;
      max-height: calc(100vh - 120px);
      overflow-y: auto;
    }
    .grid {
      display: grid;
      gap: 16px;
    }
    .contact,
    .quick,
    .convert {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      align-items: center;
    }
    .convert .o-select {
      flex: 1;
      min-width: 140px;
    }
    dl {
      display: grid;
      grid-template-columns: 90px 1fr;
      gap: 6px 12px;
      margin: 0;
      font-size: 13.5px;
    }
    dt {
      color: var(--o-text-3);
    }
    dd {
      margin: 0;
    }
    dd.msg {
      white-space: pre-line;
    }
    label {
      display: grid;
      gap: 6px;
      font-size: 12.5px;
      color: var(--o-text-2);
      font-weight: 560;
    }
    .row2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    .log {
      display: grid;
      gap: 8px;
    }
    textarea.o-input {
      height: auto;
      padding: 10px 13px;
      resize: vertical;
    }
    .mini-title {
      font-size: 12px;
      font-weight: 620;
      color: var(--o-text-2);
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    .timeline {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 12px;
    }
    .timeline li {
      display: flex;
      gap: 10px;
      font-size: 13px;
    }
    .timeline li > div {
      display: grid;
      gap: 2px;
    }
    .ic {
      width: 24px;
      height: 24px;
      border-radius: 8px;
      display: grid;
      place-items: center;
      flex: none;
      background: var(--o-surface-2);
      color: var(--o-text-2);
    }
    .ic.CALL {
      background: var(--o-success-soft);
      color: var(--o-success-ink);
    }
    .ic.STATUS,
    .ic.CONVERTED {
      background: var(--o-primary-soft);
      color: var(--o-primary-ink);
    }
    .ic.FOLLOW_UP {
      background: var(--o-warn-soft);
      color: var(--o-warn-ink);
    }
    .add {
      width: min(560px, 94vw);
      display: grid;
      gap: 14px;
    }
    .err {
      color: var(--o-danger-ink);
      margin: 0;
      font-size: 13px;
    }
    @media (max-width: 1100px) {
      .layout.has-detail {
        grid-template-columns: 1fr;
      }
      .detail {
        position: fixed;
        top: 12px;
        right: 12px;
        bottom: 12px;
        width: min(420px, calc(100vw - 24px));
        max-height: none;
        overflow-y: auto;
        z-index: 40;
        box-shadow: 0 24px 60px -12px rgba(0, 0, 0, 0.35);
        background: var(--o-bg);
      }
    }
  `,
})
export class LeadsPage implements OnInit {
  private readonly api = inject(AdminApi);
  private readonly ui = inject(Ui);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly leads = signal<Lead[]>([]);
  readonly customers = signal<CustomerRow[]>([]);
  readonly loaded = signal(false);
  readonly busy = signal(false);
  readonly view = signal<View>('');
  readonly q = signal('');
  readonly selId = signal<string | null>(null);
  readonly adding = signal(false);
  readonly formError = signal('');
  readonly statuses = LEAD_STATUSES;
  readonly label = LEAD_LABEL;
  readonly tone = LEAD_TONE;
  readonly kindIcon = KIND_ICON;
  readonly ago = ago;
  readonly shortDate = shortDate;
  note = '';
  convertTo = '';
  form = { name: '', phone: '', company: '', city: '', sites: '', source: '', message: '' };

  readonly views: { id: View; label: string }[] = [
    { id: '', label: 'All' },
    { id: 'due', label: 'Follow-up due' },
    ...LEAD_STATUSES.map((s) => ({ id: s as View, label: LEAD_LABEL[s] })),
  ];
  readonly sel = computed(() => this.leads().find((l) => l._id === this.selId()) ?? null);
  readonly filtered = computed(() => {
    const v = this.view();
    const q = this.q().trim().toLowerCase();
    return this.leads()
      .filter((l) => (v === 'due' ? this.isDue(l) : v ? l.status === v : true))
      .filter((l) => !q || [l.name, l.phone, l.company, l.city].some((x) => x?.toLowerCase().includes(q)));
  });

  ngOnInit() {
    const p = this.route.snapshot.queryParamMap;
    if (p.get('view')) this.view.set(p.get('view') as View);
    if (p.get('open')) this.selId.set(p.get('open'));
    this.load();
    this.api.get<CustomerRow[]>('/customers').then((c) => this.customers.set(c));
  }

  async load() {
    this.leads.set(await this.api.get<Lead[]>('/leads'));
    this.loaded.set(true);
  }

  count(v: View) {
    return v === 'due' ? this.leads().filter((l) => this.isDue(l)).length : v ? this.leads().filter((l) => l.status === v).length : this.leads().length;
  }

  isDue(l: Lead) {
    if (!l.followUpAt || l.status === 'WON' || l.status === 'LOST') return false;
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    return new Date(l.followUpAt) <= end;
  }

  setView(v: View) {
    this.view.set(v);
    this.router.navigate([], { queryParams: { view: v || null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  open(id: string) {
    this.selId.set(id);
    this.note = '';
    this.convertTo = '';
    this.router.navigate([], { queryParams: { open: id }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  close() {
    this.selId.set(null);
    this.router.navigate([], { queryParams: { open: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  timeline(l: Lead) {
    const items = l.activity?.length
      ? l.activity
      : [{ at: l.createdAt, kind: 'CREATED', text: 'Requested a demo on the website', by: 'Website form' } as LeadActivity];
    return [...items].reverse();
  }

  join(...v: (string | null | undefined)[]) {
    return v.filter(Boolean).join(' · ') || '–';
  }

  utm(l: Lead) {
    return Object.values(l.utm ?? {}).join(' / ');
  }

  dateVal(iso?: string | null) {
    if (!iso) return '';
    const d = new Date(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  followIn(l: Lead, days: number) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    this.patch(l, { followUpAt: this.dateVal(d.toISOString()) });
  }

  async patch(l: Lead, body: { status?: string; followUpAt?: string | null }) {
    // A date input gives YYYY-MM-DD: keep it on that day in India (10 AM IST).
    const b = { ...body };
    if (b.followUpAt && /^\d{4}-\d{2}-\d{2}$/.test(b.followUpAt)) b.followUpAt = `${b.followUpAt}T10:00:00+05:30`;
    await this.run(() => this.api.patch<Lead>(`/leads/${l._id}`, b), 'Saved');
  }

  async log(l: Lead, kind: 'CALL' | 'NOTE') {
    const text = this.note.trim();
    if (!text) return;
    if (await this.run(() => this.api.post<Lead>(`/leads/${l._id}/activity`, { kind, text }), kind === 'CALL' ? 'Call logged' : 'Note added')) this.note = '';
  }

  async convert(l: Lead) {
    await this.run(
      () => this.api.post<Lead>(`/leads/${l._id}/convert`, this.convertTo ? { companyId: this.convertTo } : {}),
      'Marked as won and linked to the customer',
    );
  }

  openAdd() {
    this.form = { name: '', phone: '', company: '', city: '', sites: '', source: '', message: '' };
    this.formError.set('');
    this.adding.set(true);
  }

  async add() {
    this.busy.set(true);
    try {
      const lead = await this.api.post<Lead>('/leads', this.form);
      this.leads.update((all) => [lead, ...all]);
      this.adding.set(false);
      this.open(lead._id);
      this.api.refreshBadge();
    } catch (e: any) {
      this.formError.set(e?.error?.message ?? 'Could not add the lead');
    } finally {
      this.busy.set(false);
    }
  }

  exportCsv() {
    downloadCsv(
      `octo-leads-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Received', 'Name', 'Phone', 'Company', 'City', 'Sites', 'Role', 'Status', 'Follow-up', 'Source', 'Message'],
      this.filtered().map((l) => [
        shortDate(l.createdAt),
        l.name,
        `+${l.phone}`,
        l.company,
        l.city,
        l.sites,
        l.role,
        LEAD_LABEL[l.status],
        l.followUpAt ? shortDate(l.followUpAt) : '',
        l.source,
        l.message,
      ]),
    );
  }

  /** Run a change, swap in the updated lead, toast the result. */
  private async run(fn: () => Promise<Lead>, ok: string) {
    this.busy.set(true);
    try {
      const updated = await fn();
      this.leads.update((all) => all.map((x) => (x._id === updated._id ? updated : x)));
      this.ui.notify(ok);
      this.api.refreshBadge();
      return true;
    } catch (e: any) {
      this.ui.notify(e?.error?.message ?? 'Could not save', true);
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}

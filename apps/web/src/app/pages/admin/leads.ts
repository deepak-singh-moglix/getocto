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
  templateUrl: './leads.html',
  styleUrl: './leads.scss',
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

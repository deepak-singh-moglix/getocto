import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Icon } from '../../ui/icon';
import { downloadCsv, inr } from '../../ui/ui.service';
import { AdminApi, ago, CustomerRow, daysSince, shortDate } from './biz';

type Filter = '' | 'active' | 'quiet' | 'setup';

/** Every customer company: owner, size, activity and money tracked. */
@Component({
  selector: 'octo-customers',
  imports: [Icon, FormsModule, RouterLink],
  templateUrl: './customers.html',
  styleUrl: './customers.scss',
})
export class CustomersPage implements OnInit {
  private readonly api = inject(AdminApi);
  readonly rows = signal<CustomerRow[] | null>(null);
  readonly q = signal('');
  readonly filter = signal<Filter>('');
  readonly filters = [
    { id: '' as const, label: 'All' },
    { id: 'active' as const, label: 'Active (7 days)' },
    { id: 'quiet' as const, label: 'Gone quiet' },
    { id: 'setup' as const, label: 'Setting up' },
  ];
  /** The next setup step, in a few words. */
  readonly stepLabel: Record<string, string> = { site: 'add a site', team: 'add the team', expense: 'first expense', material: 'first delivery' };
  readonly ago = ago;
  readonly shortDate = shortDate;
  readonly daysSince = daysSince;
  readonly inr = inr;
  readonly filtered = computed(() => {
    const q = this.q().trim().toLowerCase();
    return (this.rows() ?? [])
      .filter((c) => this.match(c, this.filter()))
      .filter((c) => !q || [c.name, c.owner?.name, c.owner?.phone].some((x) => x?.toLowerCase().includes(q)));
  });

  async ngOnInit() {
    this.rows.set(await this.api.get<CustomerRow[]>('/customers'));
  }

  private match(c: CustomerRow, f: Filter) {
    if (f === 'setup') return !!c.setup.next;
    return f === 'active' ? c.messages7d > 0 : f === 'quiet' ? daysSince(c.lastActive) > 3 : true;
  }

  count(f: Filter) {
    return (this.rows() ?? []).filter((c) => this.match(c, f)).length;
  }

  exportCsv() {
    downloadCsv(
      `octo-customers-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Company',
        'Owner',
        'Owner phone',
        'Setup steps done',
        'Next setup step',
        'Sites',
        'Supervisors',
        'Dealers',
        'Subcontractors',
        'Last active',
        'Messages 7d',
        'Spend this month',
        'Spend all time',
        'Open alerts',
        'Since',
      ],
      this.filtered().map((c) => [
        c.name,
        c.owner?.name,
        c.owner ? `+${c.owner.phone}` : '',
        `${c.setup.done}/${c.setup.total}`,
        c.setup.next ? this.stepLabel[c.setup.next] : 'Done',
        c.sites,
        c.supervisors,
        c.dealers,
        c.trades,
        c.lastActive ? new Date(c.lastActive).toLocaleString('en-IN') : 'Never',
        c.messages7d,
        c.spendMonth,
        c.spendAll,
        c.openAlerts,
        shortDate(c.createdAt),
      ]),
    );
  }
}

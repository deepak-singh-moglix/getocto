import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ROLE_LABEL, Role } from '../../models';
import { Store } from '../../store';
import { Icon } from '../../ui/icon';
import { downloadCsv } from '../../ui/ui.service';
import { initials } from '../../wa-format';

@Component({
  selector: 'octo-people',
  imports: [Icon],
  template: `
    <div class="o-page">
      <div class="o-page-head">
        <div>
          <h1>People & sites</h1>
          <p>Everyone who talks to OCTO. Owners add engineers, dealers and sites from WhatsApp; this directory updates live.</p>
        </div>
        <div class="o-actions">
          <label class="o-search">
            <octo-icon name="search" [size]="15" />
            <input class="o-input" placeholder="Search name, phone, site…" [value]="q()" (input)="q.set($any($event.target).value)" />
          </label>
          <button class="o-btn" (click)="exportCsv()" [disabled]="!filtered().length"><octo-icon name="download" [size]="16" /> Export</button>
        </div>
      </div>

      <div class="o-grid kpi">
        @for (r of roleCounts(); track r.role) {
          <div class="o-card o-kpi">
            <span class="label"><span class="swatch" [attr.data-role]="r.role"></span>{{ r.label }}</span
            ><span class="value">{{ r.count }}</span>
          </div>
        }
      </div>

      <section class="o-card">
        <div class="o-card-head">
          <octo-icon name="users" [size]="17" />
          <h3>Directory</h3>
          <div class="o-right">
            <div class="o-seg">
              <button [class.on]="role() === ''" (click)="role.set('')">All</button>
              @for (r of roles; track r) {
                <button [class.on]="role() === r" (click)="role.set(r)">{{ roleLabel[r] }}</button>
              }
            </div>
          </div>
        </div>
        <div class="o-table-wrap">
          <table class="o-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Phone</th>
                <th>Company</th>
                <th>Sites</th>
                <th>WhatsApp window</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (p of filtered(); track p.phone) {
                <tr>
                  <td>
                    <span class="person"
                      ><span class="avatar" [attr.data-role]="p.role">{{ initials(p.name) }}</span
                      ><b>{{ p.name }}</b></span
                    >
                  </td>
                  <td>
                    <span class="o-badge" [class.primary]="p.role === 'OWNER'" [class.info]="p.role === 'SUPERVISOR'" [class.warn]="p.role === 'DEALER'">{{
                      roleLabel[p.role]
                    }}</span>
                  </td>
                  <td class="mono">+{{ p.phone }}</td>
                  <td>{{ p.company || '–' }}</td>
                  <td class="muted">{{ p.sites.join(', ') || '–' }}</td>
                  <td>
                    @if (store.windowOpen(p.phone)) {
                      <span class="o-badge success"><span class="o-dot"></span>Open</span>
                    } @else {
                      <span class="o-badge" title="Only approved templates can be sent">Templates only</span>
                    }
                  </td>
                  <td class="num actions">
                    <button class="o-btn sm ghost" (click)="view(p.phone)" title="View conversation"><octo-icon name="chat" [size]="15" /> View</button>
                    <button class="o-btn sm ghost" (click)="store.openAs(p.phone)" title="Open the user chat as this person">
                      <octo-icon name="external" [size]="15" /> Chat as
                    </button>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="7">
                    <div class="o-empty">
                      <octo-icon name="users" [size]="26" /><b>No people found</b>
                      <p>Load the demo company from Operations, or onboard an owner at <code>/login</code>.</p>
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `,
  styles: `
    .person {
      display: inline-flex;
      align-items: center;
      gap: 10px;
    }
    .avatar,
    .swatch {
      border-radius: 50%;
      background: #94a3b8;
      flex: none;
    }
    .avatar {
      width: 30px;
      height: 30px;
      display: grid;
      place-items: center;
      color: #fff;
      font-size: 12px;
      font-weight: 700;
    }
    .swatch {
      width: 9px;
      height: 9px;
    }
    [data-role='OWNER'] {
      background: #0f766e;
    }
    [data-role='SUPERVISOR'] {
      background: #2563eb;
    }
    [data-role='DEALER'] {
      background: #b45309;
    }
    .actions {
      white-space: nowrap;
    }
  `,
})
export class PeoplePage {
  readonly store = inject(Store);
  private readonly router = inject(Router);
  readonly roleLabel = ROLE_LABEL;
  readonly initials = initials;
  readonly roles: Role[] = ['OWNER', 'SUPERVISOR', 'TRADE', 'DEALER', 'UNKNOWN'];
  readonly role = signal<Role | ''>('');
  readonly q = signal('');

  readonly filtered = computed(() => {
    const q = this.q().trim().toLowerCase();
    return this.store
      .people()
      .filter(
        (p) =>
          p.role !== 'GROUP' &&
          (!this.role() || p.role === this.role()) &&
          (!q || `${p.name} ${p.phone} ${p.company} ${p.sites.join(' ')}`.toLowerCase().includes(q)),
      );
  });
  readonly roleCounts = computed(() =>
    this.roles.map((role) => ({ role, label: ROLE_LABEL[role], count: this.store.people().filter((p) => p.role === role).length })),
  );

  view(phone: string) {
    this.store.select(phone);
    this.router.navigateByUrl('/admin/conversations');
  }

  exportCsv() {
    downloadCsv(
      'octo-people.csv',
      ['Name', 'Role', 'Phone', 'Company', 'Sites'],
      this.filtered().map((p) => [p.name, ROLE_LABEL[p.role], '+' + p.phone, p.company, p.sites.join('; ')]),
    );
  }
}

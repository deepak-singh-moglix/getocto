import { Component, computed, effect, inject, OnDestroy, OnInit, signal, untracked } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { Store } from '../store';
import { Icon } from '../ui/icon';
import { Ui } from '../ui/ui.service';
import { AdminApi } from './admin/biz';

interface NavItem {
  path: string;
  label: string;
  icon: string;
  badge?: () => number;
}

/** Admin shell: navigation rail, top bar (company scope, live status, theme) and the routed page. */
@Component({
  selector: 'octo-admin-console',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon],
  host: { class: 'o-admin', '[attr.data-theme]': 'ui.theme()', '[class.collapsed]': 'ui.navCollapsed()', '[class.drawer-open]': 'drawer()' },
  templateUrl: './admin-console.html',
  styleUrl: './admin-console.scss',
})
export class AdminConsole implements OnInit, OnDestroy {
  readonly store = inject(Store);
  readonly ui = inject(Ui);
  private readonly router = inject(Router);

  private readonly api = inject(AdminApi);
  readonly groups: { title: string; items: NavItem[] }[] = [
    {
      title: 'Business',
      items: [
        { path: 'home', label: 'Home', icon: 'dashboard' },
        { path: 'leads', label: 'Leads', icon: 'user', badge: () => this.api.leadBadge() },
        { path: 'customers', label: 'Customers', icon: 'building' },
        { path: 'billing', label: 'Billing', icon: 'card' },
        { path: 'ai-usage', label: 'AI usage', icon: 'cpu' },
        { path: 'failed-sends', label: 'Delivery', icon: 'alert' },
        { path: 'errors', label: 'Errors', icon: 'bug' },
      ],
    },
    {
      title: 'Company view',
      items: [
        { path: 'overview', label: 'Today', icon: 'activity' },
        { path: 'conversations', label: 'Conversations', icon: 'chat', badge: () => Object.values(this.store.unread()).reduce((a, b) => a + b, 0) },
        { path: 'ledger', label: 'Cash ledger', icon: 'ledger' },
        { path: 'payments', label: 'UPI payments', icon: 'card', badge: () => this.store.dashboard()?.summary?.pendingUpi?.length ?? 0 },
        { path: 'materials', label: 'Materials', icon: 'truck' },
        { path: 'alerts', label: 'Alerts', icon: 'bell', badge: () => this.store.dashboard()?.alerts?.length ?? 0 },
        { path: 'people', label: 'People & sites', icon: 'users' },
      ],
    },
    {
      title: 'Administration',
      items: [
        { path: 'operations', label: 'Tools', icon: 'settings' },
        { path: 'erase', label: 'Delete a number', icon: 'trash' },
      ],
    },
  ];
  private static readonly BUSINESS = new Set(['home', 'leads', 'customers', 'ai-usage', 'failed-sends', 'errors', 'erase']);

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );
  readonly title = computed(() => {
    const seg = this.seg();
    return this.groups.flatMap((g) => g.items).find((i) => i.path === seg)?.label ?? 'Home';
  });
  private readonly seg = computed(() => this.url().split('?')[0].split('/')[2] ?? 'home');
  /** Company views follow the company picker; business pages span every customer. */
  readonly companyScoped = computed(() => !AdminConsole.BUSINESS.has(this.seg()));
  readonly fullBleed = computed(() => this.url().startsWith('/admin/conversations'));
  readonly engineLabel = computed(() => {
    const e = this.store.info()?.aiEngine;
    if (!e) return 'AI: …';
    if (e === 'heuristic') return 'AI: rule-based (offline)';
    return 'AI: ' + e.replace(/^llm:/, '');
  });

  /** Slide-in menu on phones; closes on navigation. */
  readonly drawer = signal(false);
  private readonly closeOnNav = effect(() => {
    this.url();
    untracked(() => this.drawer.set(false));
  });

  menu() {
    if (matchMedia('(max-width: 900px)').matches) this.drawer.update((v) => !v);
    else this.ui.toggleNav();
  }

  ngOnInit() {
    this.store.init();
    this.api.refreshBadge();
  }

  ngOnDestroy() {
    this.store.destroy();
  }

  async signOut() {
    if (await this.ui.confirm({ title: 'Sign out?', message: 'You will need your admin password to sign back in.', confirmLabel: 'Sign out' }))
      this.store.logout();
  }
}

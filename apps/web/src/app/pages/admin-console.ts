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
  template: `
    <div class="scrim" (click)="drawer.set(false)"></div>
    <aside class="nav">
      <div class="brand">
        <img src="/favicon.svg" alt="" />
        <div class="brand-text">
          <b>OCTO</b>
          <span>Admin portal</span>
        </div>
      </div>

      <nav>
        @for (group of groups; track group.title) {
          <div class="section">{{ group.title }}</div>
          @for (item of group.items; track item.path) {
            <a [routerLink]="item.path" routerLinkActive="active" [title]="item.label">
              <octo-icon [name]="item.icon" />
              <span class="label">{{ item.label }}</span>
              @if (item.badge?.(); as n) {
                <span class="count">{{ n }}</span>
              }
            </a>
          }
        }
      </nav>

      <div class="nav-foot">
        <div class="status" [title]="'AI reader: ' + (store.info()?.aiEngine ?? '…')">
          <octo-icon name="cpu" [size]="16" />
          <span class="label">{{ engineLabel() }}</span>
        </div>
        <div class="me">
          <span class="avatar">A</span>
          <div class="label who">
            <b>Administrator</b>
            <span>admin</span>
          </div>
          <button class="icon-btn" title="Sign out" (click)="signOut()"><octo-icon name="logout" [size]="17" /></button>
        </div>
      </div>
    </aside>

    <div class="main">
      <header class="top">
        <button class="icon-btn" title="Menu" aria-label="Menu" (click)="menu()"><octo-icon name="menu" /></button>
        <div class="crumbs">
          <span class="muted">{{ companyScoped() ? (store.company()?.name ?? 'No company') : 'OCTO' }}</span>
          <span class="sep">/</span>
          <b>{{ title() }}</b>
        </div>

        <div class="top-right">
          @if (!companyScoped()) {
          } @else if (store.companies().length > 1) {
            <label class="company">
              <octo-icon name="building" [size]="16" />
              <select [value]="store.companyId() ?? ''" (change)="store.setCompany($any($event.target).value)">
                @for (c of store.companies(); track c.id) {
                  <option [value]="c.id">{{ c.name }}</option>
                }
              </select>
            </label>
          } @else if (store.company(); as c) {
            <span class="company static"><octo-icon name="building" [size]="16" /> {{ c.name }}</span>
          }
          <span class="live" [class.on]="store.connected()"> <span class="o-dot"></span>{{ store.connected() ? 'Live' : 'Reconnecting…' }} </span>
          <button class="icon-btn" [title]="ui.theme() === 'dark' ? 'Light mode' : 'Dark mode'" (click)="ui.toggleTheme()">
            <octo-icon [name]="ui.theme() === 'dark' ? 'sun' : 'moon'" />
          </button>
        </div>
      </header>

      <main [class.full]="fullBleed()">
        <router-outlet />
      </main>
    </div>

    @if (ui.toast(); as t) {
      <div class="o-toast" [class.error]="t.error" role="status"><octo-icon [name]="t.error ? 'alert' : 'check'" [size]="17" />{{ t.text }}</div>
    }
    @if (ui.confirmReq(); as c) {
      <div class="o-modal-backdrop" (click)="ui.closeConfirm(false)">
        <div class="o-modal" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
          <h3>{{ c.title }}</h3>
          <p>{{ c.message }}</p>
          <div class="o-actions">
            <button class="o-btn" (click)="ui.closeConfirm(false)">Cancel</button>
            <button class="o-btn" [class.primary]="!c.danger" [class.danger]="c.danger" (click)="ui.closeConfirm(true)">{{ c.confirmLabel }}</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: 264px minmax(0, 1fr);
      height: 100vh;
      overflow: hidden;
      transition: grid-template-columns 0.22s cubic-bezier(0.2, 0.7, 0.2, 1);
    }
    :host(.collapsed) {
      grid-template-columns: 84px minmax(0, 1fr);
    }
    :host(.collapsed) .label,
    :host(.collapsed) .brand-text,
    :host(.collapsed) .section,
    :host(.collapsed) .count {
      display: none;
    }
    :host(.collapsed) nav a,
    :host(.collapsed) .status {
      justify-content: center;
    }
    :host(.collapsed) .me {
      justify-content: center;
      flex-direction: column;
    }

    /* Floating glass rail */
    .nav {
      margin: 12px 0 12px 12px;
      border-radius: 22px;
      display: flex;
      flex-direction: column;
      min-height: 0;
      background: var(--o-glass);
      border: 1px solid var(--o-glass-border);
      box-shadow: var(--o-glass-highlight), var(--o-shadow);
      -webkit-backdrop-filter: var(--o-blur);
      backdrop-filter: var(--o-blur);
      color: var(--o-nav-text);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 20px 18px 16px;
    }
    .brand img {
      width: 36px;
      height: 36px;
      flex: none;
      border-radius: 11px;
      box-shadow: 0 6px 18px -6px rgba(45, 212, 191, 0.7);
    }
    .brand-text {
      display: grid;
      line-height: 1.2;
    }
    .brand-text b {
      color: var(--o-text);
      font-size: 15.5px;
      letter-spacing: 0.12em;
      font-weight: 700;
    }
    .brand-text span {
      font-size: 11.5px;
      color: var(--o-text-3);
      letter-spacing: 0.01em;
    }
    nav {
      flex: 1;
      overflow-y: auto;
      padding: 4px 12px;
      display: grid;
      align-content: start;
      gap: 3px;
    }
    .section {
      font-size: 10.5px;
      text-transform: uppercase;
      letter-spacing: 0.12em;
      color: var(--o-nav-muted);
      padding: 16px 12px 7px;
      font-weight: 650;
    }
    nav a {
      position: relative;
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 9px 12px;
      border-radius: 12px;
      color: var(--o-nav-text);
      text-decoration: none;
      font-size: 13.5px;
      font-weight: 540;
      transition:
        background 0.15s,
        color 0.15s;
    }
    nav a octo-icon {
      color: var(--o-text-3);
      transition: color 0.15s;
    }
    nav a:hover {
      background: var(--o-nav-hover);
      color: var(--o-text);
    }
    nav a:hover octo-icon {
      color: var(--o-text-2);
    }
    nav a.active {
      color: var(--o-primary-ink);
      font-weight: 620;
      background: linear-gradient(90deg, var(--o-primary-soft), transparent 120%);
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--o-primary) 22%, transparent);
    }
    nav a.active octo-icon {
      color: var(--o-primary);
      filter: drop-shadow(0 0 6px var(--o-primary-soft));
    }
    nav a.active::before {
      content: '';
      position: absolute;
      left: -12px;
      top: 9px;
      bottom: 9px;
      width: 3px;
      border-radius: 0 3px 3px 0;
      background: linear-gradient(180deg, var(--o-primary), var(--o-primary-2));
      box-shadow: 0 0 12px var(--o-primary);
    }
    nav a .label {
      flex: 1;
    }
    .count {
      min-width: 20px;
      height: 20px;
      border-radius: 10px;
      color: #fff;
      font-size: 11px;
      font-weight: 700;
      display: grid;
      place-items: center;
      padding: 0 6px;
      background: linear-gradient(135deg, #f43f5e, #e11d48);
      box-shadow: 0 4px 12px -4px rgba(225, 29, 72, 0.8);
    }
    .nav-foot {
      border-top: 1px solid var(--o-border);
      padding: 12px;
      display: grid;
      gap: 8px;
    }
    .status {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 11.5px;
      color: var(--o-text-2);
      padding: 8px 10px;
      border-radius: 10px;
      background: var(--o-surface-2);
      border: 1px solid var(--o-border);
      font-family: var(--o-mono);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .status octo-icon {
      color: var(--o-primary);
    }
    .me {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 6px 4px;
      border-radius: 12px;
    }
    .avatar {
      width: 34px;
      height: 34px;
      border-radius: 11px;
      color: #fff;
      display: grid;
      place-items: center;
      font-weight: 700;
      font-size: 13px;
      flex: none;
      background: linear-gradient(135deg, #2dd4bf, #6366f1);
      box-shadow: 0 6px 16px -6px rgba(99, 102, 241, 0.7);
    }
    .who {
      flex: 1;
      display: grid;
      line-height: 1.25;
      min-width: 0;
    }
    .who b {
      color: var(--o-text);
      font-size: 13px;
      font-weight: 620;
    }
    .who span {
      font-size: 11.5px;
      color: var(--o-text-3);
    }

    .main {
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
    }
    .top {
      height: 64px;
      flex: none;
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 0 24px 0 16px;
      margin: 12px 12px 0;
      border-radius: 18px;
      background: var(--o-glass-soft);
      border: 1px solid var(--o-glass-border);
      box-shadow: var(--o-glass-highlight);
      -webkit-backdrop-filter: var(--o-blur);
      backdrop-filter: var(--o-blur);
    }
    .crumbs {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 14px;
      min-width: 0;
      white-space: nowrap;
    }
    .crumbs .muted {
      color: var(--o-text-3);
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .crumbs .sep {
      color: var(--o-text-3);
      opacity: 0.6;
    }
    .crumbs b {
      font-weight: 620;
      letter-spacing: -0.01em;
    }
    .top-right {
      margin-left: auto;
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .company {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      height: 36px;
      padding: 0 6px 0 12px;
      border-radius: 11px;
      border: 1px solid var(--o-glass-border);
      background: var(--o-glass);
      color: var(--o-text-2);
      font-size: 13px;
      font-weight: 560;
      box-shadow: var(--o-glass-highlight);
    }
    .company octo-icon {
      color: var(--o-primary);
    }
    .company.static {
      padding-right: 14px;
      color: var(--o-text);
    }
    .company select {
      border: 0;
      background: transparent;
      color: var(--o-text);
      font: inherit;
      height: 34px;
      cursor: pointer;
      outline: none;
    }
    .company select option {
      background: var(--o-bg);
    }
    .live {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-size: 12px;
      font-weight: 620;
      padding: 0 12px;
      height: 28px;
      border-radius: 14px;
      color: var(--o-danger-ink);
      background: var(--o-danger-soft);
      border: 1px solid color-mix(in srgb, var(--o-danger) 25%, transparent);
    }
    .live.on {
      color: var(--o-success-ink);
      background: var(--o-success-soft);
      border-color: color-mix(in srgb, var(--o-success) 25%, transparent);
    }
    .live.on .o-dot {
      animation: pulse 2s infinite;
    }
    @keyframes pulse {
      0%,
      100% {
        opacity: 1;
      }
      50% {
        opacity: 0.35;
      }
    }
    .icon-btn {
      width: 38px;
      height: 38px;
      border: 0;
      border-radius: 11px;
      background: transparent;
      color: var(--o-text-2);
      display: grid;
      place-items: center;
      cursor: pointer;
      flex: none;
      transition:
        background 0.15s,
        color 0.15s;
    }
    .icon-btn:hover {
      background: var(--o-nav-hover);
      color: var(--o-text);
    }
    main {
      flex: 1;
      overflow-y: auto;
      min-height: 0;
    }
    main.full {
      overflow: hidden;
      display: flex;
      padding: 12px;
    }
    @media (max-width: 860px) {
      .live,
      .crumbs .muted,
      .crumbs .sep {
        display: none;
      }
    }
    .scrim {
      display: none;
    }

    /* Phones and small tablets: the rail becomes a slide-in drawer. */
    @media (max-width: 900px) {
      :host,
      :host(.collapsed) {
        grid-template-columns: minmax(0, 1fr);
      }
      :host(.collapsed) .label,
      :host(.collapsed) .brand-text,
      :host(.collapsed) .section,
      :host(.collapsed) .count {
        display: revert;
      }
      :host(.collapsed) nav a,
      :host(.collapsed) .status {
        justify-content: flex-start;
      }
      :host(.collapsed) .me {
        justify-content: flex-start;
        flex-direction: row;
      }
      :host(.collapsed) .brand-text {
        display: grid;
      }
      :host(.collapsed) .count {
        display: grid;
      }
      .nav {
        position: fixed;
        z-index: 60;
        top: 0;
        bottom: 0;
        left: 0;
        width: min(290px, 86vw);
        margin: 8px;
        border-radius: 20px;
        background: var(--o-bg);
        transform: translateX(-110%);
        transition: transform 0.24s cubic-bezier(0.2, 0.7, 0.2, 1);
        visibility: hidden;
      }
      :host(.drawer-open) .nav {
        transform: none;
        visibility: visible;
      }
      .scrim {
        position: fixed;
        inset: 0;
        z-index: 59;
        background: rgba(8, 15, 20, 0.45);
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.2s;
        display: block;
      }
      :host(.drawer-open) .scrim {
        opacity: 1;
        pointer-events: auto;
      }
      .top {
        margin: 8px 8px 0;
        padding: 0 10px 0 6px;
        height: 56px;
        gap: 6px;
      }
      .crumbs {
        font-size: 15px;
      }
      .company {
        max-width: 46vw;
        padding: 0 4px 0 10px;
      }
      .company select {
        min-width: 0;
        max-width: 100%;
        text-overflow: ellipsis;
      }
      .company.static {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
      }
      main.full {
        padding: 8px;
      }
    }
  `,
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
        { path: 'ai-usage', label: 'AI usage', icon: 'cpu' },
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
    { title: 'Administration', items: [{ path: 'operations', label: 'Tools', icon: 'settings' }] },
  ];
  private static readonly BUSINESS = new Set(['home', 'leads', 'customers', 'ai-usage']);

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

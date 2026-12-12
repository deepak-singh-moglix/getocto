import { Routes } from '@angular/router';
import { adminGuard, dashGuard, userGuard } from './auth';

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./pages/phone-login').then((m) => m.PhoneLogin), title: 'OCTO · Login' },
  { path: 'chat', canActivate: [userGuard], loadComponent: () => import('./pages/user-chat').then((m) => m.UserChat), title: 'OCTO' },
  { path: 'k/:token', loadComponent: () => import('./pages/khata-page').then((m) => m.KhataPage), title: 'Khata · OCTO' },
  { path: 'd/:token', loadComponent: () => import('./pages/dash-login').then((m) => m.DashLogin), title: 'OCTO Dashboard' },
  { path: 'dash/login', loadComponent: () => import('./pages/dash-login').then((m) => m.DashLogin), title: 'OCTO Dashboard · Login' },
  { path: 'dash', canActivate: [dashGuard], loadComponent: () => import('./pages/dashboard').then((m) => m.Dashboard), title: 'OCTO Dashboard' },
  { path: 'admin/login', loadComponent: () => import('./pages/admin-login').then((m) => m.AdminLogin), title: 'OCTO Admin · Sign in' },
  {
    path: 'admin',
    canActivate: [adminGuard],
    loadComponent: () => import('./pages/admin-console').then((m) => m.AdminConsole),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'home' },
      { path: 'home', loadComponent: () => import('./pages/admin/home').then((m) => m.BizHomePage), title: 'Home · OCTO Admin' },
      { path: 'overview', loadComponent: () => import('./pages/admin/overview').then((m) => m.OverviewPage), title: 'Today · OCTO Admin' },
      { path: 'conversations', loadComponent: () => import('./pages/admin/conversations').then((m) => m.ConversationsPage), title: 'Conversations · OCTO Admin' },
      { path: 'ledger', loadComponent: () => import('./pages/admin/ledger').then((m) => m.LedgerPage), title: 'Cash ledger · OCTO Admin' },
      { path: 'payments', loadComponent: () => import('./pages/admin/payments').then((m) => m.PaymentsPage), title: 'UPI payments · OCTO Admin' },
      { path: 'materials', loadComponent: () => import('./pages/admin/materials').then((m) => m.MaterialsPage), title: 'Materials · OCTO Admin' },
      { path: 'alerts', loadComponent: () => import('./pages/admin/alerts').then((m) => m.AlertsPage), title: 'Alerts · OCTO Admin' },
      { path: 'leads', loadComponent: () => import('./pages/admin/leads').then((m) => m.LeadsPage), title: 'Leads · OCTO Admin' },
      { path: 'customers', loadComponent: () => import('./pages/admin/customers').then((m) => m.CustomersPage), title: 'Customers · OCTO Admin' },
      { path: 'customers/:id', loadComponent: () => import('./pages/admin/customers').then((m) => m.CustomerPage), title: 'Customer · OCTO Admin' },
      { path: 'people', loadComponent: () => import('./pages/admin/people').then((m) => m.PeoplePage), title: 'People & sites · OCTO Admin' },
      { path: 'operations', loadComponent: () => import('./pages/admin/operations').then((m) => m.OperationsPage), title: 'Tools · OCTO Admin' },
      { path: '**', redirectTo: 'home' },
    ],
  },
  // Public website (pre-rendered for search engines; see app.routes.server.ts).
  {
    path: '',
    loadComponent: () => import('./site/site-layout').then((m) => m.SiteLayout),
    children: [
      { path: '', pathMatch: 'full', loadComponent: () => import('./site/pages').then((m) => m.HomePage) },
      { path: 'features', loadComponent: () => import('./site/pages').then((m) => m.FeaturesPage) },
      { path: 'how-it-works', loadComponent: () => import('./site/pages').then((m) => m.HowItWorksPage) },
      { path: 'for/:persona', loadComponent: () => import('./site/pages').then((m) => m.PersonaPage) },
      { path: 'pricing', loadComponent: () => import('./site/pages').then((m) => m.PricingPage) },
      { path: 'faq', loadComponent: () => import('./site/pages').then((m) => m.FaqPage) },
      { path: 'about', loadComponent: () => import('./site/pages').then((m) => m.AboutPage) },
      { path: 'contact', loadComponent: () => import('./site/pages').then((m) => m.ContactPage) },
      { path: 'privacy', loadComponent: () => import('./site/pages').then((m) => m.LegalPage), data: { kind: 'privacy' } },
      { path: 'terms', loadComponent: () => import('./site/pages').then((m) => m.LegalPage), data: { kind: 'terms' } },
      { path: 'blog', loadComponent: () => import('./site/pages').then((m) => m.BlogIndexPage) },
      { path: 'blog/:slug', loadComponent: () => import('./site/pages').then((m) => m.BlogPostPage) },
      { path: '404', loadComponent: () => import('./site/pages').then((m) => m.NotFoundPage) },
      { path: '**', loadComponent: () => import('./site/pages').then((m) => m.NotFoundPage) },
    ],
  },
];

import { Routes } from '@angular/router';
import { adminGuard, dashGuard, userGuard } from './auth';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'login' },
  { path: 'login', loadComponent: () => import('./pages/phone-login').then((m) => m.PhoneLogin), title: 'OCTO · Login' },
  { path: 'chat', canActivate: [userGuard], loadComponent: () => import('./pages/user-chat').then((m) => m.UserChat), title: 'OCTO' },
  { path: 'k/:token', loadComponent: () => import('./pages/khata-page').then((m) => m.KhataPage), title: 'Khata · OCTO' },
  { path: 'd/:token', loadComponent: () => import('./pages/dash-login').then((m) => m.DashLogin), title: 'OCTO Dashboard' },
  { path: 'dash/login', loadComponent: () => import('./pages/dash-login').then((m) => m.DashLogin), title: 'OCTO Dashboard · Login' },
  { path: 'dash', canActivate: [dashGuard], loadComponent: () => import('./pages/dashboard').then((m) => m.Dashboard), title: 'OCTO Dashboard' },
  { path: 'admin/login', loadComponent: () => import('./pages/admin-login').then((m) => m.AdminLogin), title: 'OCTO Console · Sign in' },
  {
    path: 'admin',
    canActivate: [adminGuard],
    loadComponent: () => import('./pages/admin-console').then((m) => m.AdminConsole),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'overview' },
      { path: 'overview', loadComponent: () => import('./pages/admin/overview').then((m) => m.OverviewPage), title: 'Overview · OCTO Console' },
      { path: 'conversations', loadComponent: () => import('./pages/admin/conversations').then((m) => m.ConversationsPage), title: 'Conversations · OCTO Console' },
      { path: 'ledger', loadComponent: () => import('./pages/admin/ledger').then((m) => m.LedgerPage), title: 'Cash ledger · OCTO Console' },
      { path: 'payments', loadComponent: () => import('./pages/admin/payments').then((m) => m.PaymentsPage), title: 'UPI payments · OCTO Console' },
      { path: 'materials', loadComponent: () => import('./pages/admin/materials').then((m) => m.MaterialsPage), title: 'Materials · OCTO Console' },
      { path: 'alerts', loadComponent: () => import('./pages/admin/alerts').then((m) => m.AlertsPage), title: 'Alerts · OCTO Console' },
      { path: 'people', loadComponent: () => import('./pages/admin/people').then((m) => m.PeoplePage), title: 'People & sites · OCTO Console' },
      { path: 'operations', loadComponent: () => import('./pages/admin/operations').then((m) => m.OperationsPage), title: 'Operations · OCTO Console' },
      { path: '**', redirectTo: 'overview' },
    ],
  },
  { path: '**', redirectTo: 'login' },
];

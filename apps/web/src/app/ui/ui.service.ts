import { Injectable, signal } from '@angular/core';

export type Theme = 'light' | 'dark';
const THEME_KEY = 'octo.admin.theme';

interface ConfirmRequest {
  title: string;
  message: string;
  /** Optional rows shown under the message, e.g. what a delete removes. */
  items?: { label: string; count: number }[];
  confirmLabel: string;
  danger: boolean;
  resolve: (ok: boolean) => void;
}

/** Admin-shell UI state: theme, toasts and confirmation dialogs. */
@Injectable({ providedIn: 'root' })
export class Ui {
  readonly theme = signal<Theme>((localStorage.getItem(THEME_KEY) as Theme | null) ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  readonly toast = signal<{ text: string; error: boolean } | null>(null);
  readonly confirmReq = signal<ConfirmRequest | null>(null);
  readonly navCollapsed = signal(localStorage.getItem('octo.admin.nav') === 'collapsed');
  private toastTimer?: ReturnType<typeof setTimeout>;

  toggleTheme() {
    this.theme.update((t) => (t === 'dark' ? 'light' : 'dark'));
    localStorage.setItem(THEME_KEY, this.theme());
  }

  toggleNav() {
    this.navCollapsed.update((v) => !v);
    localStorage.setItem('octo.admin.nav', this.navCollapsed() ? 'collapsed' : 'open');
  }

  notify(text: string, error = false) {
    clearTimeout(this.toastTimer);
    this.toast.set({ text, error });
    this.toastTimer = setTimeout(() => this.toast.set(null), 3500);
  }

  confirm(opts: { title: string; message: string; items?: { label: string; count: number }[]; confirmLabel?: string; danger?: boolean }): Promise<boolean> {
    return new Promise((resolve) => this.confirmReq.set({ confirmLabel: 'Confirm', danger: false, ...opts, resolve }));
  }

  closeConfirm(ok: boolean) {
    this.confirmReq()?.resolve(ok);
    this.confirmReq.set(null);
  }
}

/** Download rows as CSV (Excel-friendly, UTF-8 BOM). */
export function downloadCsv(filename: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const cell = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '﻿' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const inr = (n: number | null | undefined) => (n == null ? '–' : '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 }));

export function dateTime(iso: string | Date | null | undefined): string {
  if (!iso) return '–';
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
  return today ? `Today, ${time}` : `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${time}`;
}

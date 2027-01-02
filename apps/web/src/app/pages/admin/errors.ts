import { Component, inject, OnInit, signal } from '@angular/core';
import type { BugReport, ErrorChat, ErrorGroup, ErrorReport } from '@octo/shared';
import { copyText, fromStamp } from '../../ui/clipboard';
import { Icon } from '../../ui/icon';
import { dateTime } from '../../ui/ui.service';
import { AdminApi } from './biz';

/** Server warnings and errors, one row per problem, each with the chats it happened on and a bug report to copy. */
@Component({
  selector: 'octo-errors',
  imports: [Icon],
  templateUrl: './errors.html',
  styleUrl: './errors.scss',
})
export class ErrorsPage implements OnInit {
  private readonly api = inject(AdminApi);
  readonly ranges = [1, 3, 7, 14];
  readonly days = signal(3);
  readonly level = signal<'error' | 'warn'>('error');
  readonly report = signal<ErrorReport | null>(null);
  readonly error = signal<string | null>(null);
  readonly open = signal<string | null>(null);
  /** The chat whose report is being fetched or was just copied. */
  readonly copying = signal<string | null>(null);
  readonly copied = signal<string | null>(null);
  /** A report the browser would not copy: shown to select by hand. */
  readonly manual = signal<string | null>(null);
  readonly note = signal<string | null>(null);

  ngOnInit() {
    this.load(3);
  }

  async load(days: number) {
    this.days.set(days);
    this.report.set(null);
    this.error.set(null);
    try {
      const r = await this.api.get<ErrorReport>(`/errors?days=${days}`);
      this.report.set(r);
      if (!r.groups.some((g) => g.level === 'error') && r.groups.length) this.level.set('warn');
    } catch (e: any) {
      this.error.set(e?.error?.message ?? e?.message ?? 'Request failed');
    }
  }

  shown(r: ErrorReport) {
    return r.groups.filter((g) => g.level === this.level());
  }

  count(r: ErrorReport, level: 'error' | 'warn') {
    return r.groups.filter((g) => g.level === level).length;
  }

  when(at: string) {
    return dateTime(fromStamp(at));
  }

  chatWhen(c: ErrorChat) {
    return dateTime(c.at);
  }

  toggle(g: ErrorGroup) {
    this.open.set(this.open() === g.key ? null : g.key);
  }

  async copy(c: ErrorChat) {
    if (!c.messageLogId) return;
    this.copying.set(c.messageLogId);
    try {
      const r = await this.api.get<BugReport>(`/bug-report/${c.messageLogId}`);
      if (await copyText(r.text)) {
        this.copied.set(c.messageLogId);
        setTimeout(() => this.copied.set(null), 2500);
      } else this.manual.set(r.text);
    } catch (e: any) {
      this.note.set(e?.error?.message ?? 'Could not build the bug report');
      setTimeout(() => this.note.set(null), 4000);
    } finally {
      this.copying.set(null);
    }
  }
}

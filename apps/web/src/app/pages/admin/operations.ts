import { Component, computed, inject, signal } from '@angular/core';
import { Store } from '../../store';
import { Icon } from '../../ui/icon';
import { Ui } from '../../ui/ui.service';

type Job = 'haazri-prompt' | 'progress-prompt' | 'pending-upi' | 'daily-summary' | 'rental-nudge' | 'onboarding';

@Component({
  selector: 'octo-operations',
  imports: [Icon],
  templateUrl: './operations.html',
  styleUrl: './operations.scss',
})
export class OperationsPage {
  readonly store = inject(Store);
  readonly ui = inject(Ui);
  readonly running = signal<Job | null>(null);
  readonly busy = signal(false);
  readonly expirePhone = signal('');
  readonly waName = signal('');
  readonly waSite = signal('');
  readonly companySites = computed(() => this.store.people().find((p) => p.role === 'OWNER' && p.companyId === this.store.companyId())?.sites ?? []);
  readonly waGroups = computed(() =>
    this.store.people().filter((p) => p.role === 'GROUP' && p.channel === 'whatsapp' && p.companyId === this.store.companyId()),
  );

  async createWaGroup() {
    await this.guarded(() => this.store.createWhatsAppGroup(this.waName().trim(), this.waSite() || null), 'WhatsApp group requested — waiting for Meta');
    this.waName.set('');
  }
  readonly cloudAi = computed(() => {
    const e = this.store.info()?.aiEngine;
    return !!e && e !== 'heuristic';
  });
  readonly openWindows = computed(() => this.store.people().filter((p) => this.store.windowOpen(p.phone)));

  readonly jobs: { id: Job; time: string; title: string; desc: string }[] = [
    {
      id: 'haazri-prompt',
      time: '9:00 AM',
      title: 'Haazri (attendance) prompt',
      desc: 'Asks each site engineer for the labour group photo and live location.',
    },
    { id: 'progress-prompt', time: '6:00 PM', title: 'Progress & labour prompt', desc: 'Asks each site engineer for work done, labour count and photos.' },
    { id: 'pending-upi', time: '7:00 PM', title: 'Unknown-payee question', desc: 'Asks the owner to tag UPI payments OCTO could not match.' },
    {
      id: 'onboarding',
      time: '11:00 AM',
      title: 'Setup nudge',
      desc: 'Sends a new owner the next setup step (site, team, first expense, first delivery). Runs now even outside the first week.',
    },
    { id: 'rental-nudge', time: 'Mon 10 AM', title: 'Rental clock nudge', desc: 'Tells the owner what each hired item (shuttering, mixer…) has accrued.' },
    { id: 'daily-summary', time: '7:00 PM', title: 'Malik Summary PDF', desc: 'Sends the owner the day’s spend, cash in hand and deliveries.' },
  ];

  async run(job: Job, title: string) {
    this.running.set(job);
    try {
      const r = await this.store.runJob(job);
      this.ui.notify(`${title}: ${r.sent} message${r.sent === 1 ? '' : 's'} sent`);
    } catch (e: any) {
      this.ui.notify(`${title} failed: ${e?.error?.message ?? e.message}`, true);
    } finally {
      this.running.set(null);
    }
  }

  async expire() {
    const p = this.store.people().find((x) => x.phone === this.expirePhone());
    await this.store.expireWindow(this.expirePhone());
    this.expirePhone.set('');
    this.ui.notify(`24h window closed for ${p?.name ?? 'user'}`);
  }

  async seed() {
    const ok = await this.ui.confirm({
      title: 'Load demo company?',
      message: 'This erases everything in the current database, then creates Marbella Infra with its people and sites.',
      confirmLabel: 'Erase and load demo',
      danger: true,
    });
    if (!ok) return;
    await this.guarded(() => this.store.seed(), 'Demo company loaded');
  }

  async reset() {
    const ok = await this.ui.confirm({
      title: 'Erase all data?',
      message: 'Deletes every company, ledger entry, payment, delivery and conversation in this database. This cannot be undone.',
      confirmLabel: 'Erase everything',
      danger: true,
    });
    if (!ok) return;
    await this.guarded(() => this.store.reset(), 'All data erased');
  }

  private async guarded(fn: () => Promise<unknown>, done: string) {
    this.busy.set(true);
    try {
      await fn();
      this.ui.notify(done);
    } catch (e: any) {
      this.ui.notify(e?.error?.message ?? 'Action failed', true);
    } finally {
      this.busy.set(false);
    }
  }
}

import { Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { sampleChallan, sampleParchi, sampleSitePhoto, sampleUpi, SampleImage, VoiceRecorder } from './media';
import { Role } from './models';
import { ChatStore } from './chat-store';

interface Draft {
  blob: Blob;
  filename: string;
  url: string;
  kind: 'image' | 'audio';
  caption: string;
  transcript?: string;
  seconds?: number;
  forwarded: boolean;
}

const QUICK: Record<Role, string[]> = {
  OWNER: [
    'Sunil ko 20000 diye Jhatikara ke liye',
    'Report',
    'Balance',
    'Pending',
    'Sites',
    'add site Sector 62',
    'add dealer Gupta Hardware 9999000006',
    'Help',
  ],
  SUPERVISOR: [
    'Aaj 5 beldar aaye 3000 rupaye, aur 800 ka JCB diesel laga',
    '3000 nahi 3500 tha',
    'Undo',
    '200 bags UltraTech cement aaya Rakesh Traders se',
    'Boundary wall plaster 400 sqft complete, total 8 mistri 12 beldar',
    '450 ka chai nashta',
    'Balance',
    'Switch site',
  ],
  TRADE: ['Bathroom fitting complete 2nd floor', 'Tile 450 sqft laga', '40000 payment chahiye', 'Mera hisaab'],
  DEALER: ['Hello', 'Hisaab'],
  UNKNOWN: ['Hi'],
  GROUP: [],
};

const GROUP_QUICK = [
  'Ramu ko 2000 diye hafta',
  '@octo ab tak Ramu ko kitne bhej diye?',
  'Aaj 5 beldar aaye 3000 rupaye, aur 800 ka diesel',
  '200 bags UltraTech cement aaya Rakesh Traders se',
  'Kal subah 8 baje slab casting hai, sab time pe aana',
  '@octo balance',
  '@octo help',
];

@Component({
  selector: 'octo-composer',
  imports: [FormsModule],
  templateUrl: './composer.html',
  styleUrl: './composer.scss',
})
export class Composer {
  readonly store = inject(ChatStore);
  readonly role = input<Role>('UNKNOWN');
  text = '';
  readonly draft = signal<Draft | null>(null);
  readonly menu = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly recording = signal(false);
  readonly recSeconds = signal(0);
  readonly liveTranscript = signal('');
  readonly quick = computed(() => (this.store.isGroup() ? GROUP_QUICK : QUICK[this.role()]) ?? []);
  private recorder?: VoiceRecorder;
  private timer?: ReturnType<typeof setInterval>;

  private async run(fn: () => Promise<void>) {
    this.error.set('');
    this.busy.set(true);
    try {
      await fn();
    } catch (e: any) {
      this.error.set(e?.error?.message ?? e?.message ?? String(e));
    } finally {
      this.busy.set(false);
    }
  }

  readonly contactForm = signal(false);
  cName = '';
  cPhone = '';

  contactOk() {
    return this.cPhone.replace(/\D/g, '').length >= 10;
  }

  openContact() {
    this.menu.set(false);
    this.contactForm.set(true);
  }

  sendContact() {
    const phone = this.cPhone.replace(/\D/g, '');
    if (phone.length < 10) return;
    const contact = { name: this.cName.trim() || 'Contact', phone };
    this.run(async () => {
      await this.store.send({ contact });
      this.contactForm.set(false);
      this.cName = '';
      this.cPhone = '';
    });
  }

  sendText() {
    const t = this.text.trim();
    if (!t) return;
    this.text = '';
    this.run(() => this.store.send({ text: t }));
  }

  pickFile(ev: Event) {
    const f = (ev.target as HTMLInputElement).files?.[0];
    this.menu.set(false);
    if (!f) return;
    this.draft.set({ blob: f, filename: f.name, url: URL.createObjectURL(f), kind: 'image', caption: '', forwarded: false });
    (ev.target as HTMLInputElement).value = '';
  }

  async sample(kind: 'upi' | 'upi2' | 'parchi' | 'challan' | 'site') {
    this.menu.set(false);
    const utr = () => '43' + Math.floor(1e9 + Math.random() * 9e9).toString();
    let s: SampleImage;
    switch (kind) {
      case 'upi':
        s = await sampleUpi({ amount: 4500, payee: 'Ramesh Kumar', upiId: 'ramesh.k@okaxis', utr: utr() });
        break;
      case 'upi2':
        s = await sampleUpi({ amount: 2000, payee: 'Ramesh Kumar', upiId: 'ramesh.k@okaxis', utr: utr() });
        break;
      case 'parchi':
        s = await sampleParchi();
        break;
      case 'challan':
        s = await sampleChallan();
        break;
      default:
        s = await sampleSitePhoto();
    }
    const readsImages = !!this.store.me()?.aiReadsImages;
    this.draft.set({
      blob: s.blob,
      filename: s.filename,
      url: URL.createObjectURL(s.blob),
      kind: 'image',
      caption: readsImages ? '' : s.caption,
      forwarded: false,
    });
  }

  async startRec() {
    this.error.set('');
    try {
      this.recorder = new VoiceRecorder();
      this.recorder.onTranscript = (t) => this.liveTranscript.set(t);
      await this.recorder.start();
      this.recording.set(true);
      this.recSeconds.set(0);
      this.liveTranscript.set('');
      this.timer = setInterval(() => this.recSeconds.update((s) => s + 1), 1000);
    } catch (e: any) {
      this.error.set(`Microphone not available: ${e.message}`);
    }
  }

  async stopRec() {
    clearInterval(this.timer);
    this.recording.set(false);
    if (!this.recorder) return;
    const { wav, seconds, transcript } = await this.recorder.stop();
    this.draft.set({ blob: wav, filename: 'voice-note.wav', url: URL.createObjectURL(wav), kind: 'audio', caption: '', transcript, seconds, forwarded: false });
  }

  cancelRec() {
    clearInterval(this.timer);
    this.recorder?.cancel();
    this.recording.set(false);
  }

  discard() {
    const d = this.draft();
    if (d) URL.revokeObjectURL(d.url);
    this.draft.set(null);
  }

  sendDraft() {
    const d = this.draft();
    if (!d) return;
    this.run(async () => {
      await this.store.send({
        file: d.blob,
        filename: d.filename,
        text: d.kind === 'image' ? d.caption.trim() || undefined : undefined,
        transcriptHint: d.kind === 'audio' ? d.transcript?.trim() || undefined : undefined,
        forwarded: d.forwarded,
      });
      this.discard();
    });
  }
}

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
  template: `
    @if (draft(); as d) {
      <div class="draft">
        <div class="draft-head">
          <b>{{ d.kind === 'image' ? 'Send photo' : 'Send voice note' }}</b>
          <button class="x" (click)="discard()">✕</button>
        </div>
        @if (d.kind === 'image') {
          <img [src]="d.url" alt="preview" />
          <input [(ngModel)]="d.caption" placeholder="Add a caption… (needed when the AI can't read photos)" (keydown.enter)="sendDraft()" />
          <label class="chk"><input type="checkbox" [(ngModel)]="d.forwarded" /> Forwarded from a site group</label>
        } @else {
          <audio [src]="d.url" controls></audio>
          <label class="lbl">Transcript hint ({{ d.seconds?.toFixed(1) }}s) — used when the AI can't hear audio</label>
          <textarea [(ngModel)]="d.transcript" rows="2" placeholder="Type what you said, if the browser didn't catch it"></textarea>
        }
        <button class="send-draft" (click)="sendDraft()" [disabled]="busy()">Send ➤</button>
      </div>
    }

    @if (contactForm()) {
      <div class="draft">
        <div class="draft-head">
          <b>📇 Share contact card</b>
          <button class="x" (click)="contactForm.set(false)">✕</button>
        </div>
        <input [(ngModel)]="cName" placeholder="Name (e.g. Raju Plumber)" />
        <input [(ngModel)]="cPhone" placeholder="Mobile number" inputmode="tel" (keydown.enter)="sendContact()" />
        <button class="send-draft" (click)="sendContact()" [disabled]="busy() || !contactOk()">Send contact ➤</button>
      </div>
    }

    @if (quick().length && !draft()) {
      <div class="quick">
        @for (q of quick(); track q) {
          <button (click)="text = q">{{ q }}</button>
        }
      </div>
    }

    <div class="bar">
      <div class="attach-wrap">
        <button class="icon" title="Attach" (click)="menu.set(!menu())">📎</button>
        @if (menu()) {
          <div class="menu">
            <label>🖼️ Photo from device<input type="file" accept="image/*" (change)="pickFile($event)" hidden /></label>
            <button (click)="sample('upi')">🧾 Sample UPI screenshot</button>
            <button (click)="sample('upi2')">🧾 Sample UPI (repeat payee)</button>
            <button (click)="sample('parchi')">📄 Sample kachchi parchi</button>
            <button (click)="sample('challan')">🚚 Sample challan</button>
            <button (click)="sample('site')">🏗️ Sample site photo</button>
            <button (click)="openContact()">📇 Share contact</button>
          </div>
        }
      </div>

      @if (recording()) {
        <div class="rec">
          <span class="dot"></span> Recording {{ recSeconds() }}s
          <span class="live">{{ liveTranscript() }}</span>
        </div>
        <button class="icon" title="Cancel" (click)="cancelRec()">✕</button>
        <button class="send" title="Stop" (click)="stopRec()">■</button>
      } @else {
        <input class="text" [(ngModel)]="text" placeholder="Type a message (Hinglish works)" (keydown.enter)="sendText()" />
        @if (text.trim()) {
          <button class="send" (click)="sendText()" [disabled]="busy()">➤</button>
        } @else {
          <button class="send" title="Record a voice note" (click)="startRec()">🎤</button>
        }
      }
    </div>
    @if (error()) {
      <div class="error">{{ error() }}</div>
    }
  `,
  styles: `
    :host {
      display: block;
      border-top: 1px solid var(--line);
      padding-bottom: 4px;
      background: linear-gradient(0deg, rgba(255, 255, 255, 0.06), rgba(255, 255, 255, 0.02));
    }
    .bar {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 12px 12px;
    }
    .text {
      flex: 1;
      padding: 12px 16px;
      border-radius: 18px;
      font: inherit;
      font-size: 14.5px;
      color: var(--ink);
      outline: none;
      min-width: 0;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.09);
      box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.3);
      transition:
        border-color 0.15s,
        box-shadow 0.15s;
    }
    .text::placeholder {
      color: var(--muted);
    }
    .text:focus {
      border-color: rgba(45, 212, 191, 0.55);
      box-shadow: 0 0 0 4px rgba(45, 212, 191, 0.12);
    }
    .icon {
      border: 0;
      background: transparent;
      color: var(--ink);
      font-size: 19px;
      cursor: pointer;
      width: 42px;
      height: 42px;
      border-radius: 14px;
      transition: background 0.15s;
    }
    .icon:hover {
      background: var(--hover);
    }
    .send {
      width: 46px;
      height: 46px;
      border-radius: 16px;
      border: 0;
      color: #042f2b;
      font-size: 18px;
      cursor: pointer;
      flex: none;
      background: linear-gradient(135deg, #2dd4bf, #34d399);
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.35),
        var(--o-glow);
      transition:
        transform 0.15s,
        filter 0.15s;
    }
    .send:hover:not(:disabled) {
      transform: translateY(-1px);
      filter: brightness(1.06);
    }
    .send:disabled {
      opacity: 0.5;
    }
    .quick {
      display: flex;
      gap: 7px;
      padding: 10px 12px 0;
      overflow-x: auto;
      scrollbar-width: none;
      mask-image: linear-gradient(90deg, #000 90%, transparent);
    }
    .quick::-webkit-scrollbar {
      display: none;
    }
    .quick button {
      flex: none;
      border: 1px solid rgba(255, 255, 255, 0.1);
      background: rgba(255, 255, 255, 0.05);
      border-radius: 14px;
      padding: 7px 12px;
      font: inherit;
      font-size: 12.5px;
      cursor: pointer;
      color: rgba(238, 242, 248, 0.82);
      white-space: nowrap;
      transition: all 0.15s;
    }
    .quick button:hover {
      border-color: rgba(45, 212, 191, 0.5);
      color: #5eead4;
      background: rgba(45, 212, 191, 0.08);
    }
    .attach-wrap {
      position: relative;
    }
    .menu {
      position: absolute;
      bottom: 52px;
      left: 0;
      padding: 6px;
      display: grid;
      min-width: 260px;
      z-index: 10;
      border-radius: 16px;
      background: var(--o-glass-strong);
      border: 1px solid var(--o-glass-border);
      box-shadow:
        var(--o-glass-highlight),
        0 24px 50px -16px rgba(0, 0, 0, 0.8);
      -webkit-backdrop-filter: var(--o-blur);
      backdrop-filter: var(--o-blur);
    }
    .menu button,
    .menu label {
      text-align: left;
      border: 0;
      background: transparent;
      color: var(--ink);
      padding: 10px 12px;
      font: inherit;
      font-size: 13.5px;
      cursor: pointer;
      border-radius: 10px;
    }
    .menu button:hover,
    .menu label:hover {
      background: var(--hover);
    }
    .rec {
      flex: 1;
      display: flex;
      align-items: center;
      gap: 8px;
      color: #fda4af;
      font-weight: 600;
      min-width: 0;
    }
    .rec .live {
      color: var(--muted);
      font-weight: 400;
      font-style: italic;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #fb7185;
      box-shadow: 0 0 10px #fb7185;
      animation: blink 1s infinite;
      flex: none;
    }
    @keyframes blink {
      50% {
        opacity: 0.2;
      }
    }
    .draft {
      padding: 14px;
      display: grid;
      gap: 10px;
      border-bottom: 1px solid var(--line);
      background: rgba(255, 255, 255, 0.03);
    }
    .draft-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .x {
      border: 0;
      background: var(--hover);
      color: var(--ink);
      width: 30px;
      height: 30px;
      border-radius: 10px;
      cursor: pointer;
      font-size: 13px;
    }
    .draft img {
      max-height: 220px;
      max-width: 100%;
      object-fit: contain;
      border-radius: 14px;
      background: rgba(255, 255, 255, 0.04);
      justify-self: start;
      border: 1px solid var(--line);
    }
    .draft audio {
      width: 100%;
    }
    .draft input,
    .draft textarea {
      padding: 10px 13px;
      border-radius: 12px;
      font: inherit;
      resize: vertical;
      color: var(--ink);
      outline: none;
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.09);
    }
    .draft input:focus,
    .draft textarea:focus {
      border-color: rgba(45, 212, 191, 0.55);
    }
    .lbl {
      font-size: 12px;
      color: var(--muted);
    }
    .chk {
      font-size: 13px;
      color: var(--muted);
      display: flex;
      gap: 6px;
      align-items: center;
    }
    .send-draft {
      justify-self: end;
      padding: 10px 20px;
      border-radius: 14px;
      border: 0;
      color: #042f2b;
      font: inherit;
      font-weight: 700;
      cursor: pointer;
      background: linear-gradient(135deg, #2dd4bf, #34d399);
      box-shadow: var(--o-glow);
    }
    .error {
      color: #fda4af;
      font-size: 12px;
      padding: 0 16px 8px;
    }
  `,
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

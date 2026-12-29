import { Component, computed, input, output } from '@angular/core';
import { Button, ChatMessage } from './models';
import { timeLabel, WaFormatPipe } from './wa-format';

/** One message bubble: text, buttons, list, template, image, document, voice. */
@Component({
  selector: 'octo-bubble',
  imports: [WaFormatPipe],
  template: `
    @let m = msg();
    <div class="bubble" [class.in]="m.direction === 'in' && !theirs()" [class.out]="m.direction === 'out' || theirs()" [class.tpl]="m.type === 'template'">
      @if (sender(); as s) {
        <div class="sender" [style.color]="senderColor()">{{ s }}</div>
      }
      @if (m.meta?.forwarded) {
        <div class="fwd">↪ Forwarded</div>
      }
      @if (m.type === 'template') {
        <div class="tpl-tag" title="Business-initiated outside the 24h window: sent as a pre-approved Meta template (~14 paise)">
          TEMPLATE · {{ m.payload?.name }}
        </div>
      }
      @if (m.type === 'interactive') {
        <div class="reply-chip">↩ {{ m.payload?.interactive?.title ?? m.text }}</div>
      }

      @if (mediaUrl(); as url) {
        @if (isImage()) {
          <a [href]="url" target="_blank"><img [src]="url" alt="image" loading="lazy" /></a>
        } @else if (isAudio()) {
          <div class="voice">
            <span class="mic">🎤</span>
            <audio [src]="url" controls preload="none"></audio>
          </div>
          @if (transcript(); as t) {
            <div class="transcript">“{{ t }}”</div>
          }
        } @else {
          <a class="doc" [href]="url" target="_blank">
            <span class="pdf">PDF</span>
            <span class="docname">{{ m.payload?.filename ?? m.payload?.headerFilename ?? 'document' }}</span>
            <span class="open">Open ↗</span>
          </a>
        }
      }

      @if (m.type !== 'interactive' && m.text) {
        <div class="text" [innerHTML]="m.text | wa"></div>
      }
      @if (m.payload?.footer) {
        <div class="footer">{{ m.payload.footer }}</div>
      }

      <div class="meta">
        <span>{{ time(m.createdAt) }}</span>
        @if (m.direction === 'in' && !theirs()) {
          <span class="ticks" [class.read]="m.status === 'read'">✓✓</span>
        }
        @if (receipts() && m.direction === 'out' && m.channel === 'whatsapp' && m.status !== 'failed') {
          <span class="ticks" [class.read]="m.status === 'read'" [title]="receiptLabel(m.status)">{{
            m.status === 'queued' ? '🕓' : m.status === 'sent' ? '✓' : '✓✓'
          }}</span>
        }
        @if (m.status === 'failed') {
          <span class="failed" [title]="m.error ?? m.meta?.error">⚠ failed</span>
        }
      </div>

      @if (buttons().length) {
        <div class="buttons">
          @for (b of buttons(); track b.id) {
            <button (click)="tap.emit(b)">{{ b.title }}</button>
          }
        </div>
      }
      @if (m.type === 'list') {
        <div class="buttons">
          <button (click)="openList.emit(m)">☰ {{ m.payload?.buttonLabel }}</button>
        </div>
      }
    </div>
    @if (brain() && m.direction === 'in') {
      <div class="brain" [class.theirs]="theirs()">
        @if (m.meta?.interpretation; as i) {
          🧠 {{ i.intent }}
          @if (i.imageKind) {
            · {{ i.imageKind }}
          }
          · {{ i.engine }} · conf {{ i.confidence }}
          @if (i.expense) {
            · {{ i.expense.items.length }} item(s) = {{ i.expense.total }}
          }
          @if (i.upi) {
            · ₹{{ i.upi.amount }} → {{ i.upi.payeeName }} {{ i.upi.utr }}
          }
          @if (i.material) {
            · {{ i.material.dealerName }}
          }
          ·
        }
        <button class="trace" (click)="trace.emit(m)" title="Every step from arrival to the last reply">⏱ trace</button>
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
    }
    .bubble {
      max-width: min(72%, 520px);
      padding: 6px 8px 4px;
      border-radius: 8px;
      position: relative;
      box-shadow: 0 1px 0.5px rgba(0, 0, 0, 0.13);
      margin: 2px 0;
      font-size: 14.2px;
      line-height: 1.38;
      word-wrap: break-word;
    }
    .bubble.in {
      align-self: flex-end;
      background: var(--bubble-in);
      border-top-right-radius: 2px;
    }
    .bubble.out {
      align-self: flex-start;
      background: var(--bubble-out);
      border-top-left-radius: 2px;
    }
    .bubble.tpl {
      border-left: 3px solid #f59e0b;
    }
    .tpl-tag {
      font-size: 10px;
      font-weight: 700;
      color: #b45309;
      letter-spacing: 0.4px;
      margin-bottom: 4px;
    }
    .sender {
      font-size: 12.5px;
      font-weight: 650;
      margin-bottom: 1px;
    }
    .fwd {
      font-size: 12px;
      color: var(--muted);
      font-style: italic;
      margin-bottom: 2px;
    }
    .reply-chip {
      font-weight: 600;
      color: #075e54;
    }
    .text {
      padding: 0 2px;
    }
    .footer {
      font-size: 12px;
      color: var(--muted);
      margin-top: 4px;
    }
    .meta {
      display: flex;
      justify-content: flex-end;
      gap: 4px;
      font-size: 11px;
      color: var(--muted);
      margin-top: 2px;
    }
    .ticks {
      color: #94a3b8;
      letter-spacing: -3px;
    }
    .ticks.read {
      color: #34b7f1;
    }
    .failed {
      color: #b91c1c;
    }
    img {
      display: block;
      max-width: 100%;
      max-height: 320px;
      border-radius: 6px;
      margin-bottom: 4px;
    }
    .voice {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .voice audio {
      height: 36px;
      max-width: 260px;
    }
    .mic {
      font-size: 18px;
    }
    .transcript {
      font-size: 13px;
      color: #475569;
      font-style: italic;
      margin: 4px 2px;
    }
    .doc {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px;
      background: rgba(0, 0, 0, 0.04);
      border-radius: 6px;
      text-decoration: none;
      color: inherit;
      margin-bottom: 4px;
      min-width: 240px;
    }
    .pdf {
      background: #dc2626;
      color: #fff;
      font-size: 11px;
      font-weight: 800;
      padding: 6px 5px;
      border-radius: 4px;
    }
    .docname {
      flex: 1;
      font-weight: 600;
      font-size: 13px;
      word-break: break-all;
    }
    .open {
      font-size: 12px;
      color: var(--brand);
    }
    .buttons {
      display: grid;
      gap: 1px;
      margin: 6px -8px -4px;
      border-top: 1px solid var(--line-soft);
    }
    .buttons button {
      border: 0;
      background: transparent;
      color: #0284c7;
      font: inherit;
      font-weight: 600;
      padding: 9px;
      cursor: pointer;
      border-bottom: 1px solid var(--line-soft);
    }
    .buttons button:last-child {
      border-bottom: 0;
    }
    .buttons button:hover {
      background: rgba(2, 132, 199, 0.06);
    }
    .brain.theirs {
      align-self: flex-start;
    }
    .brain {
      align-self: flex-end;
      font-size: 11px;
      color: #64748b;
      background: rgba(255, 255, 255, 0.7);
      border-radius: 6px;
      padding: 2px 8px;
      margin: 0 0 6px;
      max-width: 72%;
      font-family: ui-monospace, monospace;
    }
    .brain .trace {
      border: 0;
      background: none;
      padding: 0;
      font: inherit;
      color: #0d9488;
      cursor: pointer;
      text-decoration: underline;
    }
  `,
})
export class Bubble {
  readonly msg = input.required<ChatMessage>();
  readonly brain = input(false);
  /** Group chats: name shown above the bubble (another member, or OCTO). */
  readonly sender = input<string | null>(null);
  /** Group chats: an incoming message from someone else sits on the left. */
  readonly theirs = input(false);
  /** Show WhatsApp delivery ticks on OCTO's messages (admin monitor). */
  readonly receipts = input(false);
  readonly senderColor = computed(() => {
    const s = this.sender() ?? '';
    if (s === 'OCTO') return '#14b8a6';
    const palette = ['#3b82f6', '#f59e0b', '#8b5cf6', '#ec4899', '#10b981', '#f43f5e', '#06b6d4'];
    let h = 0;
    for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return palette[h % palette.length];
  });
  /** Session token: media URLs are protected and <img>/<audio> cannot send headers. */
  readonly token = input('');
  readonly tap = output<Button>();
  readonly openList = output<ChatMessage>();
  /** Admin monitor: show this message's step-by-step trace. */
  readonly trace = output<ChatMessage>();
  readonly time = timeLabel;

  receiptLabel(status: string) {
    return status === 'read' ? 'Read' : status === 'delivered' ? 'Delivered to the phone' : status === 'sent' ? 'Sent, not delivered yet' : 'Sending';
  }

  readonly mediaUrl = computed(() => {
    const m = this.msg();
    const id = m.mediaId ?? m.payload?.headerMediaId ?? m.payload?.mediaId;
    return id ? `/api/media/${id}?token=${encodeURIComponent(this.token())}` : null;
  });
  readonly isImage = computed(() => {
    const m = this.msg();
    if (m.type === 'image') return true;
    if (m.type === 'document' || m.payload?.headerType === 'document') return false;
    return (m.type === 'buttons' || m.payload?.headerType === 'image') && !!m.payload?.headerMediaId;
  });
  readonly isAudio = computed(() => this.msg().type === 'audio');
  readonly transcript = computed(() => this.msg().meta?.interpretation?.transcript || this.msg().meta?.transcriptHint || null);
  readonly buttons = computed<Button[]>(() => {
    const p = this.msg().payload;
    return this.msg().direction === 'out' && Array.isArray(p?.buttons) ? p.buttons : [];
  });
}

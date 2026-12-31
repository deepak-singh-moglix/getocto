import { Component, signal } from '@angular/core';
import { Chat } from '../../chat';
import { Sidebar } from '../../sidebar';

/** Read-only monitor of every WhatsApp conversation, with a hand-off to the user chat. On phones: the list, then one chat full screen. */
@Component({
  selector: 'octo-conversations',
  imports: [Sidebar, Chat],
  host: { '[class.chat-open]': 'chatOpen()' },
  template: `<octo-sidebar (click)="picked($event)" /><octo-chat [backable]="true" (back)="chatOpen.set(false)" />`,
  styles: `
    :host {
      flex: 1;
      display: grid;
      grid-template-columns: minmax(280px, 360px) minmax(0, 1fr);
      /* One row the height of the page: an auto row grows to the whole chat and the newest messages get clipped. */
      grid-template-rows: minmax(0, 1fr);
      min-height: 0;
      height: 100%;
      border-radius: var(--o-radius);
      overflow: hidden;
      border: 1px solid var(--o-glass-border);
      background: var(--o-glass);
      box-shadow: var(--o-glass-highlight), var(--o-shadow);
      -webkit-backdrop-filter: var(--o-blur);
      backdrop-filter: var(--o-blur);
    }
    @media (max-width: 900px) {
      :host {
        grid-template-columns: 260px minmax(0, 1fr);
      }
    }
    @media (max-width: 760px) {
      :host {
        grid-template-columns: minmax(0, 1fr);
      }
      :host(.chat-open) octo-sidebar {
        display: none;
      }
      :host(:not(.chat-open)) octo-chat {
        display: none;
      }
    }
  `,
})
export class ConversationsPage {
  readonly chatOpen = signal(false);

  picked(e: Event) {
    if ((e.target as HTMLElement).closest('button.row')) this.chatOpen.set(true);
  }
}

import { Component } from '@angular/core';
import { Chat } from '../../chat';
import { Sidebar } from '../../sidebar';

/** Read-only monitor of every WhatsApp conversation, with a hand-off to the user chat. */
@Component({
  selector: 'octo-conversations',
  imports: [Sidebar, Chat],
  template: `<octo-sidebar /><octo-chat />`,
  styles: `
    :host {
      flex: 1; display: grid; grid-template-columns: minmax(280px, 360px) minmax(0, 1fr); min-height: 0; height: 100%;
      border-radius: var(--o-radius); overflow: hidden; border: 1px solid var(--o-glass-border);
      background: var(--o-glass); box-shadow: var(--o-glass-highlight), var(--o-shadow);
      -webkit-backdrop-filter: var(--o-blur); backdrop-filter: var(--o-blur);
    }
    @media (max-width: 900px) { :host { grid-template-columns: 260px minmax(0, 1fr); } }
  `,
})
export class ConversationsPage {}

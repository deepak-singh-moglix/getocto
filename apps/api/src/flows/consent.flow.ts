import { Injectable } from '@nestjs/common';
import { InboundMessage } from '../channels/channel.types';
import { DEFAULT_LANG, Lang, langOf } from '../common/i18n';
import { DirectoryService } from '../core/directory.service';
import { MessagingService } from '../core/messaging.service';
import { optWish } from './consent';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { CONSENT } from './text/consent.text';
import { Turn } from './turn';

/**
 * STOP / START for OCTO's own messages (prompts, nudges, reports, templates). A clear STOP from
 * anyone (owner, supervisor, dealer, subcontractor, a lead) is read before anything else; vaguer
 * wording that Gemini reads as STOP_MESSAGES gets a Yes/No first. Replies to the person's own
 * messages still go: only business-initiated ones stop.
 */
@Injectable()
export class ConsentFlow implements FlowHandler {
  constructor(
    private readonly dir: DirectoryService,
    private readonly messaging: MessagingService,
  ) {}

  routes(): FlowRoutes {
    return {
      intents: { STOP_MESSAGES: (t) => this.ask(t) },
      buttons: { optout: (t, [choice]) => (choice === 'yes' ? this.stop(t) : t.reply(CONSENT(t).kept)) },
    };
  }

  /** A 1:1 message that is a clear STOP (or START while stopped): answered here. False when it is not one. */
  async onDirect(msg: InboundMessage): Promise<boolean> {
    if (msg.interactive?.id) return false;
    const wish = optWish(msg.text);
    if (!wish) return false;
    const out = await this.messaging.isOptedOut(msg.from);
    if (wish === 'start' && !out) return false;
    await this.messaging.setOptedOut(msg.from, wish === 'stop');
    const t = CONSENT(await this.langOf(msg.from));
    await this.messaging.send(msg.from, { kind: 'text', text: wish === 'stop' ? t.stopped : t.started });
    return true;
  }

  private ask(turn: Turn) {
    const t = CONSENT(turn);
    return (turn.replyPrivate ?? turn.reply)({
      kind: 'buttons',
      text: t.ask,
      buttons: [
        { id: 'optout:yes', title: t.yes },
        { id: 'optout:no', title: t.no },
      ],
    });
  }

  private async stop(turn: Turn) {
    await this.messaging.setOptedOut(turn.user.phone, true);
    return (turn.replyPrivate ?? turn.reply)(CONSENT(turn).stopped);
  }

  private async langOf(phone: string): Promise<Lang> {
    const who = await this.dir.resolve(phone);
    return who.kind === 'user' ? langOf(who.user, who.company) : DEFAULT_LANG;
  }
}

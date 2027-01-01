import { Injectable, Logger } from '@nestjs/common';
import { teamPhones } from '../common/team';
import { MessagingService } from '../core/messaging.service';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { SUPPORT } from './text/support.text';
import { Turn } from './turn';

/**
 * "can we talk?", "baat karni hai": the person wants a human. The OCTO team (the same phones that
 * hear about website leads) gets who asked and their number; the person is told to expect a call.
 * The team's own numbers are never shown to the customer.
 */
@Injectable()
export class SupportFlow implements FlowHandler {
  private readonly log = new Logger(SupportFlow.name);

  constructor(private readonly messaging: MessagingService) {}

  routes(): FlowRoutes {
    return { intents: { TALK_TO_TEAM: (t) => this.talk(t) } };
  }

  async talk(turn: Turn) {
    const reply = turn.replyPrivate ?? turn.reply;
    const to = teamPhones();
    if (!to.length) return reply(SUPPORT(turn).noTeam);
    const u = turn.user;
    const who = `${u.name} (${u.role === 'OWNER' ? 'Owner' : 'Supervisor'}, ${turn.company.name})`;
    const text = `📞 *Call request*\n${who}\n📞 +${u.phone}\n💬 ${turn.msg.text ?? '(voice/photo)'}`;
    let told = 0;
    for (const phone of to) {
      try {
        // The approved new-lead template carries it when the team's 24h window is closed.
        const r = await this.messaging.sendProactive(
          phone,
          { kind: 'text', text },
          { kind: 'template', name: 'octo_new_lead', language: 'en', params: [`Call request: ${who}`, `+${u.phone}`, '-'], preview: text },
        );
        if (r !== 'skipped') told++;
      } catch (e) {
        this.log.warn(`call request to ${phone.slice(-4)} failed: ${e.message}`);
      }
    }
    this.log.log(`call request: ${turn.company.name} - ${u.role} - team told: ${told}/${to.length}`);
    return reply(told ? SUPPORT(turn).told(u.name) : SUPPORT(turn).noTeam);
  }
}

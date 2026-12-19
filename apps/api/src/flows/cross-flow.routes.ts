import { Injectable } from '@nestjs/common';
import { DirectoryService } from '../core/directory.service';
import { MediaService } from '../core/media.service';
import { DashboardService } from '../dashboard/dashboard.service';
import { ExpenseFlow } from './expense.flow';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { KhataFlow } from './khata.flow';
import { LabourService } from './labour.service';
import { ProgressFlow } from './progress.flow';
import { QueryFlow } from './query.flow';
import { TradeFlow } from './trade.flow';

const HISAAB = /\b(hisaab|hisab|khata|khaata|baaki|baki|due)\b/i;

/**
 * Routes that need more than one flow to decide where a message goes:
 * "Raju Plumber ko 5000" (a known worker or subcontractor is the payee), "Rakesh ka hisaab"
 * (a dealer's khata, a subcontractor's statement, or a payee total), "balance" (owner vs
 * supervisor), and "what is this photo?" buttons. Single-flow routes live in their flow.
 */
@Injectable()
export class CrossFlowRoutes implements FlowHandler {
  constructor(
    private readonly dir: DirectoryService,
    private readonly media: MediaService,
    private readonly dash: DashboardService,
    private readonly expense: ExpenseFlow,
    private readonly labour: LabourService,
    private readonly progress: ProgressFlow,
    private readonly query: QueryFlow,
    private readonly khata: KhataFlow,
    private readonly trade: TradeFlow,
  ) {}

  routes(): FlowRoutes {
    return {
      intents: {
        EXPENSE: async (turn, interp, site) => {
          // "Raju Plumber ko 5000 advance": a known trade / worker is the payee.
          if (interp.expense && !interp.expense.paidTo) {
            const t = (turn.msg.text ?? '').toLowerCase();
            const names = [...(await this.dir.companyTrades(turn.company._id)).map((x) => x.name), ...(await this.labour.workerNames(turn.company._id))].sort(
              (a, b) => b.length - a.length,
            );
            const hit = names.find((n) => new RegExp(`(^|\\s)${n.toLowerCase().replace(/[^a-z0-9 ]/g, '.')}\\s+(ko|ku)\\b`).test(t));
            if (hit) interp.expense.paidTo = hit;
          }
          return this.expense.expense(turn, interp, site);
        },
        BALANCE: (turn, interp) => (turn.user.role === 'OWNER' ? this.query.cashPosition(turn, interp) : this.expense.balance(turn)),
        PAYEE_TOTAL: async (turn, interp) => {
          const text = turn.msg.text ?? '';
          const dealer = interp.query?.name ? await this.khata.findDealer(turn.company._id, interp.query.name) : null;
          if (dealer && HISAAB.test(text)) return this.khata.show(turn, interp, dealer);
          if (!dealer && interp.query?.name && /\b(hisaab|hisab|khata)\b/i.test(text) && (await this.trade.ownerStatement(turn, interp.query.name))) return;
          return this.query.payeeTotal(turn, interp);
        },
        DEALER_KHATA: async (turn, interp) => {
          if (
            interp.query?.name &&
            !(await this.khata.findDealer(turn.company._id, interp.query.name)) &&
            (await this.trade.ownerStatement(turn, interp.query.name))
          )
            return;
          return this.khata.show(turn, interp);
        },
        DASHBOARD: (turn) => this.dash.sendLink(turn),
      },
      buttons: {
        // The answer to "📷 Photo mili. Ye kya hai?"
        img_kind: async (turn, [mediaId, kind]) => {
          const media = await this.media.get(mediaId);
          if (!media) return turn.reply('Photo nahi mili.');
          if (kind === 'SITE_PHOTO') return this.progress.update({ ...turn, media }, { intent: 'PROGRESS_UPDATE', confidence: 1, progress: { work: [] } });
          await this.media.setMeta(media._id, { kind });
          await this.dir.setAwaiting(turn.user.phone, kind === 'PARCHI' ? 'EXPENSE_CLARIFY' : 'CHALLAN_CLARIFY', { mediaId }, 120);
          return turn.reply(
            kind === 'PARCHI'
              ? 'Parchi ka total amount aur item bol ya likh ke bhej dein. Jaise: "3800 - 5 beldar 3000, diesel 800"'
              : 'Kya maal aaya aur kis dealer se? Jaise: "200 bori cement Rakesh Traders se"',
          );
        },
      },
    };
  }
}

import { Injectable } from '@nestjs/common';
import { isLang, Lang, LANG_LABEL } from '../common/i18n';
import { Interpretation } from '../common/types';
import { DirectoryService } from '../core/directory.service';
import { FlowHandler, FlowRoutes } from './flow-registry';
import { menuMessage } from './menu';
import { LANGUAGE } from './text/language.text';
import { Turn } from './turn';

/**
 * The bot's reply language for one person: "English", "Hinglish mein", "language", or the
 * [English] / [Hinglish] buttons. Only replies change; people may type either language.
 */
@Injectable()
export class LanguageFlow implements FlowHandler {
  constructor(private readonly dir: DirectoryService) {}

  routes(): FlowRoutes {
    return {
      intents: { LANGUAGE: (t, i) => this.onIntent(t, i) },
      buttons: { lang: (t, [code]) => (isLang(code) ? this.set(t, code) : this.ask(t)) },
    };
  }

  onIntent(turn: Turn, interp: Interpretation) {
    return interp.language ? this.set(turn, interp.language) : this.ask(turn);
  }

  /** "Which language?" with the current one named. */
  ask(turn: Turn) {
    const t = LANGUAGE(turn);
    return turn.reply({
      kind: 'buttons',
      text: t.ask(LANG_LABEL[turn.lang]),
      buttons: [
        { id: 'lang:en', title: '🇬🇧 English' },
        { id: 'lang:hinglish', title: '🇮🇳 Hinglish' },
      ],
    });
  }

  /** Saves the person's choice and answers in the new language, with the menu. */
  async set(turn: Turn, lang: Lang) {
    // In a group the choice is still the sender's own: their 1:1 replies follow it.
    await this.dir.setUserLanguage(turn.company._id, turn.user._id, lang);
    const t = LANGUAGE(lang);
    if (turn.group) return turn.reply(t.setInGroup(turn.user.name));
    return turn.reply(menuMessage(turn.user.role, t.done, lang));
  }
}

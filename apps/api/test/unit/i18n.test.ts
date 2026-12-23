// Reply language: who gets which language, the catalogues, the "English" / "Hinglish" command.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { AiContext } from '../../src/ai/ai.types';
import { HeuristicEngine, isLanguageCommand, languageCommand } from '../../src/ai/heuristic.engine';
import { contextOf } from '../../src/ai/openai-compat.engine';
import { catalogue, DEFAULT_LANG, isLang, langOf } from '../../src/common/i18n';
import { menuMessage, menuRows, MENUS, tipText, TIPS, TIPS_EN } from '../../src/flows/menu';
import { unsupportedReply } from '../../src/flows/router.helpers';
import { pickLabel, siteList } from '../../src/flows/turn';

describe('langOf: own choice, then the company default, then Hinglish', () => {
  test('nothing set → Hinglish', () => assert.equal(langOf({}, { settings: {} }), 'hinglish'));
  test('company English → English', () => assert.equal(langOf({ language: null }, { settings: { language: 'en' } }), 'en'));
  test('own choice wins over the company', () => assert.equal(langOf({ language: 'hinglish' }, { settings: { language: 'en' } }), 'hinglish'));
  test('own English in a Hinglish company', () => assert.equal(langOf({ language: 'en' }, { settings: { language: 'hinglish' } }), 'en'));
  test('junk values are ignored', () => assert.equal(langOf({ language: 'fr' as any }, { settings: { language: 'de' as any } }), DEFAULT_LANG));
  test('no user, no company', () => assert.equal(langOf(null, null), 'hinglish'));
  test('isLang', () => {
    assert.ok(isLang('en') && isLang('hinglish'));
    assert.ok(!isLang('hindi') && !isLang(null));
  });
});

describe('catalogue: one key set, both languages', () => {
  const T = catalogue({ hinglish: { hi: 'Namaste', n: (k: number) => `${k} entry` }, en: { hi: 'Hello', n: (k: number) => `${k} entries` } });
  test('picks by Lang', () => assert.equal(T('en').hi, 'Hello'));
  test('picks by anything with .lang (a Turn)', () => assert.equal(T({ lang: 'hinglish' }).n(2), '2 entry'));
  test('unknown language falls back to Hinglish', () => assert.equal(T('xx' as any).hi, 'Namaste'));
});

describe('"English" / "Hinglish" / "language" is read by the rules', () => {
  for (const [text, want] of [
    ['English', 'en'],
    ['english please', 'en'],
    ['reply in English', 'en'],
    ['English mein baat karo', 'en'],
    ['Talk to me english', 'en'],
    ['Can you talk to me in English?', 'en'],
    ['please reply in english only', 'en'],
    ['mujhse english mein baat karo', 'en'],
    ['ab se hinglish mein jawab do', 'hinglish'],
    ['Hinglish', 'hinglish'],
    ['hindi mein bolo', 'hinglish'],
    ['language', null],
    ['change language', null],
    ['bhasha', null],
  ] as const) {
    test(`"${text}" → ${want ?? 'ask'}`, async () => {
      assert.ok(isLanguageCommand(text));
      assert.equal(languageCommand(text), want);
      const r = await new HeuristicEngine().interpret({ text }, { role: 'OWNER', sites: [], engineers: [], dealers: [], today: '2026-12-21' });
      assert.equal(r.intent, 'LANGUAGE');
      assert.equal(r.language, want);
    });
  }
  for (const text of [
    'English cement 50 bori aaya',
    'Rakesh ko 5000 diye',
    'how much cement is left',
    'hindi teacher ko 500 diye',
    'hi',
    'menu',
    'English aur Hindi dono',
    '',
  ]) {
    test(`"${text}" is not a language switch`, () => assert.ok(!isLanguageCommand(text)));
  }
});

describe('English menu: same rows and ids, fits WhatsApp', () => {
  for (const role of ['OWNER', 'SUPERVISOR'] as const) {
    test(`${role} rows keep their ids`, () =>
      assert.deepEqual(
        menuRows(role, 'en').map((r) => r.id),
        MENUS[role].map((r) => r.id),
      ));
    test(`${role} rows are all English and within limits`, () => {
      for (const [i, r] of menuRows(role, 'en').entries()) {
        // "UPI screenshot" is the same in both languages; the description still changes.
        assert.notEqual(r.title + r.description, MENUS[role][i].title + MENUS[role][i].description, `${r.id} is not translated`);
        assert.ok(r.title.length <= 24 && r.description.length <= 72, r.title);
      }
    });
  }
  test('Hinglish menu is unchanged by default', () => assert.deepEqual(menuRows('OWNER'), MENUS.OWNER));
  test('menu button label', () => {
    const m = menuMessage('OWNER', 'x', 'en');
    assert.equal(m.kind === 'list' && m.buttonLabel, 'Open menu');
    assert.equal((menuMessage('OWNER', 'x') as any).buttonLabel, 'Menu kholein');
  });
  test('every tip has an English version', () => assert.deepEqual(Object.keys(TIPS_EN).sort(), Object.keys(TIPS).sort()));
  test('tipText picks the language', () => {
    assert.equal(tipText('upi'), TIPS.upi);
    assert.equal(tipText('upi', 'en'), TIPS_EN.upi);
    assert.equal(tipText('nope', 'en'), undefined);
  });
});

describe('small shared texts', () => {
  test('unsupported message, both languages', () => {
    assert.match(unsupportedReply('video'), /Video abhi save nahi hota/);
    assert.match(unsupportedReply('video', 'en'), /Videos aren't saved yet/);
  });
  test('site picker label', () => {
    const site = { _id: 's1', name: 'Jhatikara' } as any;
    assert.equal((siteList('?', [site, site, site, site], 'x', 'en') as any).buttonLabel, 'Pick a site');
    assert.equal((siteList('?', [site, site, site, site], 'x') as any).buttonLabel, 'Site chunein');
    assert.equal(pickLabel('en'), 'Choose');
  });
  test('the model is told the reply language', () => {
    const ctx: AiContext = { role: 'OWNER', sites: [], engineers: [], dealers: [], today: '2026-12-21' };
    assert.match(contextOf({ ...ctx, replyLanguage: 'en' }), /Reply language: English/);
    assert.match(contextOf(ctx), /Reply language: Hinglish/);
  });
});

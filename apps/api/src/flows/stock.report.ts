import { OutboundMessage } from '../channels/channel.types';
import { DEFAULT_LANG, Lang } from '../common/i18n';
import { MENU_BUTTON } from './menu';
import { dayLabel, qtyText } from './stock';
import { StockHistory } from './stock.service';
import { STOCK } from './text/stock.text';

const num = (n: number) => (n ? String(Number.isInteger(n) ? n : Math.round(n * 100) / 100) : '-');

/**
 * "Diesel issue report": one material day by day in its own unit (litres, bori), then the totals and
 * what is left. Left below zero means arrivals were never logged, so it says "unknown", not a minus.
 */
export function historyMessage(siteName: string, h: StockHistory, lang: Lang = DEFAULT_LANG): OutboundMessage {
  const t = STOCK(lang);
  const line = (day: string, a: string, b: string) => `${day.padEnd(8)}${a.padStart(7)}${b.padStart(7)}`;
  const rows = h.days.map((d) => line(dayLabel(d.dateKey), num(d.in), num(d.used)));
  const text = [
    t.historyHead(h.material, siteName),
    h.opening ? t.historyOpening(qtyText(h.opening.qty, h.unit), dayLabel(h.opening.dateKey)) : '',
    rows.length ? ['```', line(...t.historyCols), ...rows, '```'].join('\n') : t.historyNone(h.material),
    h.days.length >= 14 ? t.historyOlder(14) : '',
    rows.length ? t.historyTotals(qtyText(h.totalIn, h.unit), qtyText(h.totalUsed, h.unit)) : '',
    h.left < 0 ? t.historyUnknown(h.material, h.unit) : t.historyLeft(qtyText(h.left, h.unit)),
  ];
  return { kind: 'buttons', text: text.filter(Boolean).join('\n'), buttons: [MENU_BUTTON] };
}

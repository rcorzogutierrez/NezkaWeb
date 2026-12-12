import { priceText } from '../products/product';
import { type Cell, type Sheet, xlsx } from '../xlsx/xlsx';
import { type PriceChange, changeKind, changePercent } from './price-history';
import type { ProduceCategory } from './produce';

/** The words the sheet needs, in the language of the app. */
export interface PriceHistorySheetText {
  readonly title: string;
  readonly subtitle: string;
  readonly headers: readonly [string, string, string, string, string, string, string, string];
  readonly groups: Readonly<Record<ProduceCategory, string>>;
  readonly firstPrice: string;
  readonly cleared: string;
  readonly when: (c: PriceChange) => string;
}

function money(price: number | null): string {
  return price === null ? '' : priceText(price);
}

function change(c: PriceChange, text: PriceHistorySheetText): string {
  switch (changeKind(c)) {
    case 'first':
      return text.firstPrice;
    case 'cleared':
      return text.cleared;
    default: {
      const pct = changePercent(c) ?? 0;
      return `${pct > 0 ? '+' : ''}${pct}%`;
    }
  }
}

/** The price changes shown, one per row, newest first. */
export function priceHistorySheet(
  changes: readonly PriceChange[],
  text: PriceHistorySheetText,
): Sheet {
  const rows: (Cell | null)[][] = [
    [{ value: text.title, style: 'title' }],
    [{ value: text.subtitle, style: 'subtitle' }],
    [],
    text.headers.map((value) => ({ value, style: 'header' as const })),
  ];
  for (const c of changes) {
    const values = [
      text.when(c),
      c.name,
      c.unit,
      text.groups[c.category],
      money(c.before),
      money(c.after),
      change(c, text),
      c.byName,
    ];
    rows.push(values.map((value) => ({ value, style: 'cell' as const })));
  }
  return {
    name: 'History',
    widths: [20, 34, 14, 22, 10, 10, 14, 18],
    rows,
    freeze: { rows: 4, cols: 2 },
    headerRow: 4,
  };
}

export function priceHistoryXlsx(
  changes: readonly PriceChange[],
  text: PriceHistorySheetText,
): Blob {
  return xlsx(priceHistorySheet(changes, text));
}

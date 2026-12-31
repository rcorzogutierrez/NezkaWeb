import type { Timestamp } from 'firebase/firestore';
import { fold } from '../clients/client';
import {
  PRODUCE_CATEGORIES,
  type Produce,
  type ProduceCategory,
  isProduceCategory,
  produceName,
} from '../produce/produce';

/**
 * Inventory of the fresh produce, counted in boxes: the same pack the item is priced and sold
 * in ("Presentación"). Goods received add, the sales imported from QuickBooks subtract, and
 * losses or a physical count correct it. Every change is a movement that nobody edits or
 * deletes; the stock document keeps the running total so the screen does not add them up.
 */

export const STOCK_COLLECTION = 'produceStock';
export const MOVES_COLLECTION = 'inventoryMoves';
export const QB_MAP_COLLECTION = 'qbItemMap';
export const QB_LINES_COLLECTION = 'qbSalesLines';
export const IMPORTS_COLLECTION = 'inventoryImports';

/** Longest values; `firestore.rules` checks the same limits. */
export const INVENTORY_MAX = {
  qty: 100_000,
  ref: 120,
  party: 120,
  note: 200,
  item: 200,
  byName: 100,
} as const;

/** Document `produceStock/{produceId}`: how many boxes there are now. */
export interface Stock {
  readonly id: string;
  /** Boxes on hand. Can go below zero when sales were imported before the goods were entered. */
  readonly qty: number;
  /** Below or at this many boxes it is "Poco"; null: no alert for this item. */
  readonly min: number | null;
  /** When goods last came in. */
  readonly lastInAt: Timestamp | null;
  /** When it was last counted; null: never counted, the first count is the starting stock. */
  readonly countedAt: Timestamp | null;
}

/**
 * What a movement is: goods received, a QuickBooks sale or return (credit memo), a loss
 * (spoiled), a gift or sample, another adjustment, or the correction of a physical count.
 */
export const MOVE_KINDS = ['in', 'sale', 'return', 'loss', 'gift', 'other', 'count'] as const;
export type MoveKind = (typeof MOVE_KINDS)[number];

/** Adjustments typed by hand, outside a count. */
export const ADJUST_KINDS = ['loss', 'gift', 'other'] as const;
export type AdjustKind = (typeof ADJUST_KINDS)[number];

/** Why a count found fewer boxes than the app expected. */
export const COUNT_REASONS = ['count', 'loss', 'gift'] as const;
export type CountReason = (typeof COUNT_REASONS)[number];

/** Document `inventoryMoves/{id}`. */
export interface Move {
  readonly id: string;
  readonly produceId: string;
  /** Name, unit and group copied so the movement reads well if the item changes. */
  readonly name: string;
  readonly unit: string;
  readonly category: ProduceCategory;
  readonly kind: MoveKind;
  /** Boxes: positive in, negative out. */
  readonly qty: number;
  /** Boxes left after it. */
  readonly after: number;
  /** Day it happened, YYYY-MM-DD (the receipt or invoice date). */
  readonly day: string;
  /** Receipt or invoice number, or a note. */
  readonly ref: string;
  /** Supplier for goods received, customer for sales. */
  readonly party: string;
  /** Cost per box of goods received, when typed. */
  readonly cost: number | null;
  /** Lines saved together share it (one receipt, one import, one count). */
  readonly entryId: string;
  /** Null for a moment while the server stamps it. */
  readonly at: Timestamp | null;
  readonly by: string;
  readonly byName: string;
}

/** Document `inventoryImports/{id}`: one QuickBooks sales report applied. */
export interface SalesImport {
  readonly id: string;
  readonly fileName: string;
  /** First and last invoice day in the report, YYYY-MM-DD. */
  readonly from: string;
  readonly to: string;
  readonly invoices: number;
  readonly lines: number;
  /** Boxes taken out (returns already netted). */
  readonly boxes: number;
  readonly firstNum: string;
  readonly lastNum: string;
  readonly at: Timestamp | null;
  readonly byName: string;
}

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function toStock(id: string, data: Record<string, unknown>): Stock {
  const min = data['min'];
  return {
    id,
    qty: num(data['qty']),
    min: typeof min === 'number' && Number.isFinite(min) && min >= 0 ? min : null,
    lastInAt: (data['lastInAt'] as Timestamp | null | undefined) ?? null,
    countedAt: (data['countedAt'] as Timestamp | null | undefined) ?? null,
  };
}

export function isMoveKind(value: unknown): value is MoveKind {
  return typeof value === 'string' && (MOVE_KINDS as readonly string[]).includes(value);
}

export function toMove(id: string, data: Record<string, unknown>): Move {
  const cost = data['cost'];
  return {
    id,
    produceId: text(data['produceId']),
    name: text(data['name']),
    unit: text(data['unit']),
    category: isProduceCategory(data['category']) ? data['category'] : 'other',
    kind: isMoveKind(data['kind']) ? data['kind'] : 'other',
    qty: num(data['qty']),
    after: num(data['after']),
    day: text(data['day']),
    ref: text(data['ref']),
    party: text(data['party']),
    cost: typeof cost === 'number' && Number.isFinite(cost) && cost >= 0 ? cost : null,
    entryId: text(data['entryId']),
    at: (data['at'] as Timestamp | null | undefined) ?? null,
    by: text(data['by']),
    byName: text(data['byName']),
  };
}

export function toSalesImport(id: string, data: Record<string, unknown>): SalesImport {
  return {
    id,
    fileName: text(data['fileName']),
    from: text(data['from']),
    to: text(data['to']),
    invoices: num(data['invoices']),
    lines: num(data['lines']),
    boxes: num(data['boxes']),
    firstNum: text(data['firstNum']),
    lastNum: text(data['lastNum']),
    at: (data['at'] as Timestamp | null | undefined) ?? null,
    byName: text(data['byName']),
  };
}

/** Newest first; one still being stamped counts as now. */
export function compareMoves(a: Move, b: Move): number {
  return (b.at?.toMillis?.() ?? Infinity) - (a.at?.toMillis?.() ?? Infinity) || 0;
}

/** Boxes rounded to two decimals, so 0.1 + 0.2 stays 0.3. */
export function roundQty(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * A number of boxes as typed: "12", "2.5", "1,200". Empty is null (not typed). Returns NaN
 * when it is not a number.
 */
export function parseQty(input: string): number | null {
  const clean = input.trim().replace(/,(?=\d{3}(\D|$))/g, '');
  if (!clean) return null;
  if (!/^-?\d+(\.\d{1,2})?$/.test(clean)) return NaN;
  const value = Number(clean);
  return Math.abs(value) < INVENTORY_MAX.qty ? value : NaN;
}

/** "12", "2.5": no trailing zeros. */
export function qtyText(value: number): string {
  return String(roundQty(value));
}

// Status --------------------------------------------------------------------------------------

/** "none": nothing was ever entered for it, so it is not tracked yet. */
export type StockLevel = 'out' | 'low' | 'ok' | 'none';

export function stockLevel(stock: Stock | undefined): StockLevel {
  if (!stock) return 'none';
  if (stock.qty <= 0) return 'out';
  if (stock.min !== null && stock.qty <= stock.min) return 'low';
  return 'ok';
}

/** One line of the inventory screen: the item and its stock. */
export interface StockRow {
  readonly item: Produce;
  readonly stock: Stock | undefined;
  readonly level: StockLevel;
}

/**
 * Items on the inventory screen: every item that is sold, and one that is not sold any more
 * while it still has boxes counted.
 */
export function stockRows(
  items: readonly Produce[],
  stock: ReadonlyMap<string, Stock>,
): readonly StockRow[] {
  return items
    .filter((item) => item.active || (stock.get(item.id)?.qty ?? 0) !== 0)
    .map((item) => {
      const s = stock.get(item.id);
      return { item, stock: s, level: stockLevel(s) };
    });
}

export const STOCK_SORTS = ['need', 'group', 'most', 'recent'] as const;
export type StockSort = (typeof STOCK_SORTS)[number];

export function isStockSort(value: unknown): value is StockSort {
  return typeof value === 'string' && (STOCK_SORTS as readonly string[]).includes(value);
}

/** Sorts that keep the group titles (the others mix the groups). */
export function stockSortKeepsGroups(sort: StockSort): boolean {
  return sort === 'need' || sort === 'group';
}

const LEVEL_ORDER: Record<StockLevel, number> = { out: 0, low: 1, ok: 2, none: 3 };

function byName(a: StockRow, b: StockRow): number {
  return (
    a.item.name.localeCompare(b.item.name, 'en', { sensitivity: 'base' }) ||
    a.item.unit.localeCompare(b.item.unit, 'en', { numeric: true })
  );
}

function byGroup(a: StockRow, b: StockRow): number {
  return PRODUCE_CATEGORIES.indexOf(a.item.category) - PRODUCE_CATEGORIES.indexOf(b.item.category);
}

export function stockSorter(sort: StockSort): (a: StockRow, b: StockRow) => number {
  switch (sort) {
    case 'need':
      return (a, b) => byGroup(a, b) || LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || byName(a, b);
    case 'group':
      return (a, b) => byGroup(a, b) || byName(a, b);
    case 'most':
      return (a, b) => (b.stock?.qty ?? -Infinity) - (a.stock?.qty ?? -Infinity) || byName(a, b);
    case 'recent':
      return (a, b) =>
        (b.stock?.lastInAt?.toMillis?.() ?? 0) - (a.stock?.lastInAt?.toMillis?.() ?? 0) ||
        byName(a, b);
  }
}

/** Quick filters of the inventory screen. */
export const STOCK_CHECKS = ['low', 'out', 'noMin'] as const;
export type StockCheck = (typeof STOCK_CHECKS)[number];

export function isStockCheck(value: unknown): value is StockCheck {
  return typeof value === 'string' && (STOCK_CHECKS as readonly string[]).includes(value);
}

export function meetsStockCheck(row: StockRow, check: StockCheck): boolean {
  switch (check) {
    case 'low':
      return row.level === 'low';
    case 'out':
      return row.level === 'out';
    case 'noMin':
      return !!row.stock && row.stock.min === null;
  }
}

/** What needs ordering: out first, then low, by group and name. */
export function toOrder(rows: readonly StockRow[]): readonly StockRow[] {
  return rows
    .filter((r) => r.level === 'out' || r.level === 'low')
    .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || byGroup(a, b) || byName(a, b));
}

/** Name, unit, group, ref and party, ignoring case and accents. */
/** `code` is the item's QuickBooks code today (movements do not keep it). */
export function matchesMoveSearch(m: Move, search: string, code = ''): boolean {
  const words = fold(search).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = fold(`${code} ${m.name} ${m.unit} ${m.ref} ${m.party}`);
  return words.every((w) => haystack.includes(w));
}

/** Filters of the movements screen. */
export const MOVE_FILTERS = ['all', 'in', 'sales', 'adjust', 'count'] as const;
export type MoveFilter = (typeof MOVE_FILTERS)[number];

export function meetsMoveFilter(m: Move, filter: MoveFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'in':
      return m.kind === 'in';
    case 'sales':
      return m.kind === 'sale' || m.kind === 'return';
    case 'adjust':
      return m.kind === 'loss' || m.kind === 'gift' || m.kind === 'other';
    case 'count':
      return m.kind === 'count';
  }
}

export const MOVE_RANGES = ['today', '7d', '30d', 'all'] as const;
export type MoveRange = (typeof MOVE_RANGES)[number];

/** First moment of the range, or null for everything. */
export function moveRangeStart(range: MoveRange, now: Date): Date | null {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  switch (range) {
    case 'today':
      return start;
    case '7d':
      start.setDate(start.getDate() - 6);
      return start;
    case '30d':
      start.setDate(start.getDate() - 29);
      return start;
    case 'all':
      return null;
  }
}

/** `Inventory_Moves_2026-12-12.xlsx`. */
export function movesFileName(date: string): string {
  return `Inventory_Moves_${date}.xlsx`;
}

/** The text of an order to the supplier, for WhatsApp. */
export function orderText(
  rows: readonly StockRow[],
  labels: {
    readonly title: string;
    readonly line: (name: string, qty: string, min: string) => string;
  },
): string {
  const lines = rows.map((r) =>
    labels.line(
      produceName(r.item) + (r.item.unit ? ` ${r.item.unit}` : ''),
      qtyText(r.stock?.qty ?? 0),
      r.stock?.min === null || r.stock?.min === undefined ? '—' : qtyText(r.stock.min),
    ),
  );
  return [labels.title, '', ...lines].join('\n');
}

/** YYYY-MM-DD plus one day. */
export function nextDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return '';
  const date = new Date(y, m - 1, d + 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

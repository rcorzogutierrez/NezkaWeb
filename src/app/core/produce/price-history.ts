import type { Timestamp } from 'firebase/firestore';
import { fold } from '../clients/client';
import { type ProduceCategory, isProduceCategory } from './produce';

/**
 * Document `producePriceHistory/{id}`: one price change of a fresh item. Written together with
 * the change and never edited or deleted, so it is a faithful record. Name and unit are copied
 * so the change still reads well if the item is renamed or deleted.
 */
export interface PriceChange {
  readonly id: string;
  readonly produceId: string;
  readonly name: string;
  readonly unit: string;
  readonly category: ProduceCategory;
  /** Price before (null: it had none). */
  readonly before: number | null;
  /** Price after (null: it was cleared). */
  readonly after: number | null;
  /** Null for a moment while the server stamps it. */
  readonly at: Timestamp | null;
  /** Who made the change: uid and name at that time. */
  readonly by: string;
  readonly byName: string;
}

export const PRICE_HISTORY_COLLECTION = 'producePriceHistory';

/** Longest name kept for who made the change; `firestore.rules` checks the same. */
export const PRICE_HISTORY_MAX_BY_NAME = 100;

function priceOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

export function toPriceChange(id: string, data: Record<string, unknown>): PriceChange {
  return {
    id,
    produceId: typeof data['produceId'] === 'string' ? data['produceId'] : '',
    name: typeof data['name'] === 'string' ? data['name'] : '',
    unit: typeof data['unit'] === 'string' ? data['unit'] : '',
    category: isProduceCategory(data['category']) ? data['category'] : 'other',
    before: priceOrNull(data['before']),
    after: priceOrNull(data['after']),
    at: (data['at'] as Timestamp | null | undefined) ?? null,
    by: typeof data['by'] === 'string' ? data['by'] : '',
    byName: typeof data['byName'] === 'string' ? data['byName'] : '',
  };
}

/** Newest first; one still being stamped counts as now. */
export function compareChanges(a: PriceChange, b: PriceChange): number {
  return (b.at?.toMillis?.() ?? Infinity) - (a.at?.toMillis?.() ?? Infinity) || 0;
}

export type ChangeKind = 'up' | 'down' | 'first' | 'cleared';

export function changeKind(c: Pick<PriceChange, 'before' | 'after'>): ChangeKind {
  if (c.before === null) return 'first';
  if (c.after === null) return 'cleared';
  return c.after > c.before ? 'up' : 'down';
}

/** Change in percent, rounded to one decimal; null when there is no before or after. */
export function changePercent(c: Pick<PriceChange, 'before' | 'after'>): number | null {
  if (c.before === null || c.after === null) return null;
  return Math.round(((c.after - c.before) / c.before) * 1000) / 10;
}

/** Lowest, highest and current price of one item's history (oldest to newest). */
export function historyStats(changes: readonly PriceChange[]): {
  readonly low: number | null;
  readonly high: number | null;
} {
  const prices = changes.flatMap((c) => [c.before, c.after]).filter((p) => p !== null);
  return {
    low: prices.length ? Math.min(...prices) : null,
    high: prices.length ? Math.max(...prices) : null,
  };
}

/** Name and unit, ignoring case and accents. */
/** `code` is the item's QuickBooks code today (changes do not keep it). */
export function matchesChangeSearch(c: PriceChange, search: string, code = ''): boolean {
  const words = fold(search).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = fold(`${code} ${c.name} ${c.unit}`);
  return words.every((w) => text.includes(w));
}

/** Time windows of the history page. */
export const HISTORY_RANGES = ['today', '30d', '90d', 'all'] as const;
export type HistoryRange = (typeof HISTORY_RANGES)[number];

export function isHistoryRange(value: unknown): value is HistoryRange {
  return typeof value === 'string' && (HISTORY_RANGES as readonly string[]).includes(value);
}

/** Start of a window, or null for all of it. */
export function rangeStart(range: HistoryRange, now: Date): Date | null {
  if (range === 'all') return null;
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (range === '30d') start.setDate(start.getDate() - 29);
  if (range === '90d') start.setDate(start.getDate() - 89);
  return start;
}

/** `Price_History_Elpidio_Jr_2026-12-12.xlsx`. */
export function priceHistoryFileName(date: string): string {
  return `Price_History_Elpidio_Jr_${date}.xlsx`;
}

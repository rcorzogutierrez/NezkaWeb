import type { Timestamp } from 'firebase/firestore';
import { isIsoDate } from '../estimates/estimate';
import { type ProduceCategory, isProduceCategory } from '../produce/produce';
import { COUNT_REASONS, type CountReason, type StockRow, roundQty } from './inventory';

/**
 * The physical count of the day: someone walks the warehouse and types the boxes of each item
 * without seeing what the app says. It is kept in the cloud as it is typed, so it can go on on
 * another phone, and then it is reviewed: the stock is set to what was counted (adjusted) or the
 * count is only kept. One count per day, `inventoryCounts/{YYYY-MM-DD}`.
 */

export const COUNTS_COLLECTION = 'inventoryCounts';

/** Longest values; `firestore.rules` checks the same limits. */
export const COUNT_MAX = { countedBy: 100, items: 400 } as const;

/** Counting, counted and waiting for review, adjusted, or kept without adjusting. */
export const COUNT_STATUSES = ['open', 'done', 'adjusted', 'saved'] as const;
export type CountStatus = (typeof COUNT_STATUSES)[number];

/** One item of a reviewed count: what was counted and what the app said then. */
export interface CountedLine {
  readonly id: string;
  readonly name: string;
  readonly unit: string;
  readonly category: ProduceCategory;
  readonly counted: number;
  readonly app: number;
  /** Why fewer boxes, when fewer; 'count' otherwise. */
  readonly reason: CountReason;
  /** First count of the item: its starting stock, not a difference. */
  readonly initial: boolean;
  /** Boxes of each brand, when it was counted by brand; `counted` is their sum. */
  readonly brands: readonly BrandCount[];
}

/** Boxes of one brand of an item. */
export interface BrandCount {
  readonly brand: string;
  readonly counted: number;
}

/** Document `inventoryCounts/{day}`. */
export interface PhysicalCount {
  readonly day: string;
  readonly status: CountStatus;
  /** Who walks the warehouse (typed, it may not be an app user). */
  readonly countedBy: string;
  /** Boxes counted by item id (for an item counted by brand, the sum of its brands). */
  readonly counts: ReadonlyMap<string, number>;
  /** Boxes of each brand, by item id, for the items counted by brand. */
  readonly brandCounts: ReadonlyMap<string, ReadonlyMap<string, number>>;
  readonly startedAt: Timestamp | null;
  readonly updatedAt: Timestamp | null;
  readonly updatedByName: string;
  readonly finishedAt: Timestamp | null;
  /** Who adjusted or kept it, and when. */
  readonly closedAt: Timestamp | null;
  readonly closedByName: string;
  /** Every counted item as it was reviewed; empty until then. */
  readonly lines: readonly CountedLine[];
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function stamp(value: unknown): Timestamp | null {
  return (value as Timestamp | null | undefined) ?? null;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function isCountStatus(value: unknown): value is CountStatus {
  return typeof value === 'string' && (COUNT_STATUSES as readonly string[]).includes(value);
}

function toLine(value: unknown): CountedLine | null {
  if (!value || typeof value !== 'object') return null;
  const d = value as Record<string, unknown>;
  const counted = num(d['counted']);
  const id = text(d['id']);
  if (!id || counted === null) return null;
  const reason = d['reason'];
  return {
    id,
    name: text(d['name']),
    unit: text(d['unit']),
    category: isProduceCategory(d['category']) ? d['category'] : 'other',
    counted,
    app: num(d['app']) ?? 0,
    reason: (COUNT_REASONS as readonly unknown[]).includes(reason)
      ? (reason as CountReason)
      : 'count',
    initial: d['initial'] === true,
    brands: Array.isArray(d['brands'])
      ? d['brands'].flatMap((b: unknown) => {
          const x = (b ?? {}) as Record<string, unknown>;
          const n = num(x['counted']);
          return typeof x['brand'] === 'string' && x['brand'] && n !== null
            ? [{ brand: x['brand'], counted: n }]
            : [];
        })
      : [],
  };
}

function toBrandCounts(raw: unknown): Map<string, ReadonlyMap<string, number>> {
  const out = new Map<string, ReadonlyMap<string, number>>();
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue;
    const brands = new Map<string, number>();
    for (const [brand, n] of Object.entries(value as Record<string, unknown>)) {
      const v = num(n);
      if (brand && v !== null && v >= 0) brands.set(brand, v);
    }
    if (brands.size) out.set(id, brands);
  }
  return out;
}

/** The boxes of an item's brands added up; null when none was counted. */
export function brandTotal(brands: ReadonlyMap<string, number | null>): number | null {
  let total: number | null = null;
  for (const n of brands.values()) if (n !== null) total = roundQty((total ?? 0) + n);
  return total;
}

export function toPhysicalCount(id: string, data: Record<string, unknown>): PhysicalCount {
  const counts = new Map<string, number>();
  const raw = data['counts'];
  if (raw && typeof raw === 'object') {
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      const n = num(value);
      if (n !== null && n >= 0) counts.set(key, n);
    }
  }
  const lines = Array.isArray(data['lines'])
    ? data['lines'].map(toLine).filter((l): l is CountedLine => l !== null)
    : [];
  return {
    day: isIsoDate(text(data['day'])) ? text(data['day']) : id,
    status: isCountStatus(data['status']) ? data['status'] : 'open',
    countedBy: text(data['countedBy']),
    counts,
    brandCounts: toBrandCounts(data['brandCounts']),
    startedAt: stamp(data['startedAt']),
    updatedAt: stamp(data['updatedAt']),
    updatedByName: text(data['updatedByName']),
    finishedAt: stamp(data['finishedAt']),
    closedAt: stamp(data['closedAt']),
    closedByName: text(data['closedByName']),
    lines,
  };
}

/** Adjusted or kept: nothing changes it any more. */
export function isClosed(count: PhysicalCount): boolean {
  return count.status === 'adjusted' || count.status === 'saved';
}

// Review ----------------------------------------------------------------------------------------

/** What the review shows for one item; `diff` is null when it was not counted. */
export interface ReviewLine {
  readonly row: StockRow;
  readonly counted: number | null;
  readonly app: number;
  readonly diff: number | null;
  readonly initial: boolean;
}

/** Each item next to what was counted for it. */
export function reviewLines(
  rows: readonly StockRow[],
  counts: ReadonlyMap<string, number>,
): readonly ReviewLine[] {
  return rows.map((row) => {
    const counted = counts.get(row.item.id) ?? null;
    const app = row.stock?.qty ?? 0;
    return {
      row,
      counted,
      app,
      diff: counted === null ? null : roundQty(counted - app),
      initial: !row.stock?.countedAt,
    };
  });
}

export interface CountSummary {
  readonly counted: number;
  readonly total: number;
  /** Counted with a difference (first counts are not differences). */
  readonly diffs: number;
  /** Boxes missing (positive) and over. */
  readonly short: number;
  readonly over: number;
}

export function countSummary(
  lines: readonly { counted: number | null; diff: number | null; initial: boolean }[],
): CountSummary {
  let counted = 0;
  let diffs = 0;
  let short = 0;
  let over = 0;
  for (const l of lines) {
    if (l.counted === null || l.diff === null) continue;
    counted++;
    if (l.initial || l.diff === 0) continue;
    diffs++;
    if (l.diff < 0) short -= l.diff;
    else over += l.diff;
  }
  return { counted, total: lines.length, diffs, short: roundQty(short), over: roundQty(over) };
}

/** The summary of a reviewed count, from the lines it keeps. */
export function savedSummary(count: PhysicalCount): CountSummary {
  return countSummary(
    count.lines.map((l) => ({
      counted: l.counted,
      diff: roundQty(l.counted - l.app),
      initial: l.initial,
    })),
  );
}

// Alert -----------------------------------------------------------------------------------------

/** Working days run Monday to Saturday; Sunday does not count. */
export const ALERT_WORKING_DAYS = 4;

function parseDay(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Working days (Monday to Saturday) after `from` and before `to`, both left out. */
export function workingDaysBetween(from: string, to: string): number {
  const end = parseDay(to);
  const day = parseDay(from);
  day.setDate(day.getDate() + 1);
  let n = 0;
  while (day < end) {
    if (day.getDay() !== 0) n++;
    day.setDate(day.getDate() + 1);
  }
  return n;
}

/** The last count that was finished (counted, adjusted or kept), newest first in `counts`. */
export function lastFinished(counts: readonly PhysicalCount[]): PhysicalCount | null {
  return counts.find((c) => c.status !== 'open') ?? null;
}

/**
 * Whether to warn that nobody counted: four whole working days passed since the last finished
 * count. `days` is how many; `last` is null when there was never one.
 */
export function countAlert(
  counts: readonly PhysicalCount[],
  today: string,
): { readonly days: number; readonly last: PhysicalCount | null } | null {
  const last = lastFinished(counts);
  if (!last) return { days: 0, last: null };
  if (last.day >= today) return null;
  const days = workingDaysBetween(last.day, today);
  return days >= ALERT_WORKING_DAYS ? { days, last } : null;
}

/** Names typed before, newest first, to offer when choosing who counts. */
export function knownCounters(counts: readonly PhysicalCount[]): readonly string[] {
  const seen = new Set<string>();
  for (const c of counts) {
    const name = c.countedBy.trim();
    if (name) seen.add(name);
  }
  return [...seen];
}

/** "31 dic" / "Dec 31", or "jue, 31 dic" / "Thu, Dec 31" with the weekday. */
export function countDayLabel(iso: string, lang: 'es' | 'en', weekday = false): string {
  if (!isIsoDate(iso)) return iso;
  return new Intl.DateTimeFormat(lang === 'es' ? 'es' : 'en-US', {
    day: 'numeric',
    month: 'short',
    ...(weekday ? { weekday: 'short' as const } : {}),
  })
    .format(parseDay(iso))
    .replace('.', '');
}

import { fold } from '../clients/client';
import type { Produce } from '../produce/produce';

/**
 * USDA Miami terminal market prices, saved once a business day by the GitHub Action in
 * `.github/workflows/usda.yml` (script `scripts/usda/sync.mjs`): one document per report.
 */
export const USDA_COLLECTION = 'usdaMarket';
export const USDA_REPORTS = ['fruits', 'vegetables'] as const;

export const USDA_GROUPS = ['fruits', 'vegetables', 'herbs'] as const;
export type UsdaGroup = (typeof USDA_GROUPS)[number];

/** One line of the report: a commodity in one package, origin, variety and size. */
export interface UsdaLine {
  /** Stable id, saved on the paired produce items (`usdaKey`). */
  readonly key: string;
  readonly group: UsdaGroup;
  /** "Bananas", "Tomatoes, Cherry". */
  readonly commodity: string;
  readonly variety: string;
  readonly package: string;
  readonly origin: string;
  readonly size: string;
  /** Low and high price per day, aligned with `UsdaMarket.dates` (null: not reported that day). */
  readonly lo: readonly (number | null)[];
  readonly hi: readonly (number | null)[];
}

export interface UsdaMarket {
  /** Days of the report, oldest first ("2026-12-16"). */
  readonly dates: readonly string[];
  /** Latest day of any report. */
  readonly reportDate: string | null;
  readonly lines: readonly UsdaLine[];
}

export const EMPTY_MARKET: UsdaMarket = { dates: [], reportDate: null, lines: [] };

function numbers(value: unknown, length: number): (number | null)[] {
  const list = Array.isArray(value) ? value : [];
  return Array.from({ length }, (_, i) => {
    const n = list[i];
    return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
  });
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function isGroup(value: unknown): value is UsdaGroup {
  return typeof value === 'string' && (USDA_GROUPS as readonly string[]).includes(value);
}

/**
 * The reports joined into one market: their dates merged, and each line's prices placed on the
 * merged days, so every line shares one calendar.
 */
export function toMarket(docs: readonly (Record<string, unknown> | undefined)[]): UsdaMarket {
  const parsed = docs.filter((d): d is Record<string, unknown> => !!d);
  const dates = [...new Set(parsed.flatMap((d) => (Array.isArray(d['dates']) ? d['dates'] : [])))]
    .filter((d): d is string => typeof d === 'string')
    .sort();
  const index = new Map(dates.map((d, i) => [d, i]));
  const lines: UsdaLine[] = [];
  for (const d of parsed) {
    const own = (Array.isArray(d['dates']) ? d['dates'] : []).map(String);
    for (const raw of Array.isArray(d['lines']) ? d['lines'] : []) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>;
      const key = str(r['key']);
      const commodity = str(r['commodity']);
      if (!key || !commodity) continue;
      const lo = numbers(r['lo'], own.length);
      const hi = numbers(r['hi'], own.length);
      const place = (values: (number | null)[]) => {
        const out: (number | null)[] = dates.map(() => null);
        own.forEach((date, i) => {
          const at = index.get(date);
          if (at !== undefined) out[at] = values[i];
        });
        return out;
      };
      lines.push({
        key,
        group: isGroup(r['group']) ? r['group'] : 'vegetables',
        commodity,
        variety: str(r['variety']),
        package: str(r['package']),
        origin: str(r['origin']),
        size: str(r['size']),
        lo: place(lo),
        hi: place(hi),
      });
    }
  }
  lines.sort(
    (a, b) =>
      a.commodity.localeCompare(b.commodity, 'en') ||
      a.package.localeCompare(b.package, 'en') ||
      a.origin.localeCompare(b.origin, 'en') ||
      a.variety.localeCompare(b.variety, 'en'),
  );
  return { dates, reportDate: dates.at(-1) ?? null, lines };
}

/** What the list shows of a line: its last reported day and the change since the day before. */
export interface UsdaQuote {
  /** Index in `dates` of the last day with a price. */
  readonly at: number;
  readonly low: number;
  readonly high: number;
  /** Middle of the range, the number in the coloured box. */
  readonly mid: number;
  /** Change of `mid` since the previous reported day (null: no previous day). */
  readonly change: number | null;
}

function midAt(line: UsdaLine, i: number): number | null {
  const lo = line.lo[i];
  const hi = line.hi[i] ?? lo;
  if (lo === null || lo === undefined || hi === null || hi === undefined) return null;
  return Math.round(((lo + hi) / 2) * 100) / 100;
}

export function quoteOf(line: UsdaLine): UsdaQuote | null {
  let at = -1;
  for (let i = line.lo.length - 1; i >= 0; i--) {
    if (midAt(line, i) !== null) {
      at = i;
      break;
    }
  }
  if (at < 0) return null;
  const mid = midAt(line, at) ?? 0;
  let change: number | null = null;
  for (let i = at - 1; i >= 0; i--) {
    const prev = midAt(line, i);
    if (prev !== null) {
      change = Math.round((mid - prev) * 100) / 100;
      break;
    }
  }
  return { at, low: line.lo[at] ?? mid, high: line.hi[at] ?? mid, mid, change };
}

/** The middle price of every day (null where not reported), for the charts. */
export function midSeries(line: UsdaLine): (number | null)[] {
  return line.lo.map((_, i) => midAt(line, i));
}

/** The low/high range of the day `daysBack` reported days before the last one, if any. */
export function rangeBefore(
  line: UsdaLine,
  dates: readonly string[],
  days: number,
): { low: number; high: number } | null {
  const quote = quoteOf(line);
  if (!quote) return null;
  const target = Date.parse(dates[quote.at]) - days * 86_400_000;
  for (let i = quote.at - 1; i >= 0; i--) {
    if (Date.parse(dates[i]) <= target && line.lo[i] !== null) {
      return { low: line.lo[i] ?? 0, high: line.hi[i] ?? line.lo[i] ?? 0 };
    }
  }
  return null;
}

/** "40 lb cartons · Costa Rica · Green · 200s", without the empty parts. */
export function lineDetail(line: UsdaLine): string {
  return [line.package, line.origin, line.variety, line.size].filter(Boolean).join(' · ');
}

/** Spanish names Rafa may type for USDA (English) commodities. */
const SYNONYMS: Record<string, string> = {
  aguacate: 'avocado',
  platano: 'plantain',
  guineo: 'banana',
  limon: 'lime lemon',
  pina: 'pineapple',
  fresa: 'strawberry',
  mango: 'mango',
  tomate: 'tomato',
  pepino: 'cucumber',
  cebolla: 'onion',
  papa: 'potato',
  ajo: 'garlic',
  repollo: 'cabbage',
  zanahoria: 'carrot',
  pimiento: 'pepper',
  aji: 'pepper',
  yuca: 'yuca cassava',
  calabaza: 'calabaza squash',
  apio: 'celery',
  lechuga: 'lettuce',
  naranja: 'orange',
  uva: 'grape',
  sandia: 'watermelon',
  melon: 'cantaloupe honeydew',
  manzana: 'apple',
  pera: 'pear',
  coco: 'coconut',
  culantro: 'recao culantro',
  cilantro: 'cilantro',
  berenjena: 'eggplant',
  chayote: 'chayote',
  malanga: 'malanga',
  name: 'yam',
  boniato: 'batata sweet potato',
};

/** "Tomatoes" -> "tomato", "Cherries" -> "cherry": enough to compare USDA and Rafa's names. */
export function singular(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (word.length > 4 && /(oes|ches|shes|xes)$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

function words(text: string): string[] {
  return fold(text)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 || /\d/.test(w))
    .map(singular);
}

/** Search in commodity, variety, package and origin; Spanish names find English ones. */
export function matchesUsdaSearch(line: UsdaLine, search: string): boolean {
  const query = fold(search).split(/\s+/).filter(Boolean);
  if (!query.length) return true;
  const text = words(
    `${line.commodity} ${line.variety} ${line.package} ${line.origin} ${line.size}`,
  );
  return query.every((q) => {
    const options = [q, ...(SYNONYMS[q]?.split(' ') ?? [])].map(singular);
    return options.some((o) => text.some((w) => w.startsWith(o)));
  });
}

/** Counts like "200s", "60 ct", "110/150 ct" -> [200], [60], [110, 150]. */
function counts(text: string): number[] {
  return [...fold(text).matchAll(/(\d+)\s*(?:s\b|ct\b|count)/g)]
    .map((m) => Number(m[1]))
    .concat(
      [...fold(text).matchAll(/(\d+)\/(\d+)\s*ct/g)].flatMap((m) => [Number(m[1]), Number(m[2])]),
    );
}

/**
 * How much a produce item looks like a USDA line, from 0 (nothing alike): the share of the USDA commodity's
 * words found in the item's name, plus a little when the count (60 ct / 60s) or variety matches.
 */
export function similarity(line: UsdaLine, item: Pick<Produce, 'name' | 'unit'>): number {
  const commodity = words(line.commodity);
  const name = words(`${item.name} ${item.unit}`);
  if (!commodity.length) return 0;
  const hits = commodity.filter((w) => name.includes(w)).length;
  if (!hits) return 0;
  let score = hits / commodity.length;
  const variety = words(line.variety);
  if (variety.some((w) => name.includes(w))) score += 0.15;
  const lineCounts = counts(`${line.size} ${line.package}`);
  if (lineCounts.length && counts(item.unit).some((c) => lineCounts.includes(c))) score += 0.2;
  return Math.round(score * 100) / 100;
}

/** The produce items most like a line, best first (at most `max`, only real matches). */
export function suggestionsFor(
  line: UsdaLine,
  items: readonly Produce[],
  max = 4,
): readonly Produce[] {
  return items
    .map((p) => ({ p, score: similarity(line, p) }))
    .filter((s) => s.score >= 0.5)
    .sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name, 'en'))
    .slice(0, max)
    .map((s) => s.p);
}

/**
 * When the GitHub Action downloads the prices (UTC hours, Monday to Friday; see
 * `.github/workflows/usda.yml`), plus a margin for GitHub's delay in starting it.
 */
export const USDA_SYNC_HOURS_UTC = [17, 21] as const;
const SYNC_MARGIN_MS = 45 * 60_000;

/**
 * The last moment newer prices may have been saved, at or before `now`. A copy kept after it is
 * current; one kept before it is read again.
 */
export function latestSync(now: number): number {
  const day = new Date(now);
  day.setUTCHours(0, 0, 0, 0);
  for (let back = 0; back < 8; back++) {
    const start = day.getTime() - back * 86_400_000;
    const weekday = new Date(start).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    for (const hour of [...USDA_SYNC_HOURS_UTC].reverse()) {
      const at = start + hour * 3_600_000 + SYNC_MARGIN_MS;
      if (at <= now) return at;
    }
  }
  return 0;
}

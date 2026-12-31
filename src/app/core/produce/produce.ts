import type { Timestamp } from 'firebase/firestore';
import { fold } from '../clients/client';
import { type ProducePhotoRef, toPhotoRefs } from './produce-photos';

/** Groups of the price list, in the order they are printed. */
export const PRODUCE_CATEGORIES = [
  'fruits',
  'vegetables',
  'greens',
  'herbs',
  'roots',
  'other',
] as const;

export type ProduceCategory = (typeof PRODUCE_CATEGORIES)[number];

/** Group titles on the PDF, which is in English like the catalog. */
export const PRODUCE_CATEGORY_PDF: Record<ProduceCategory, string> = {
  fruits: 'FRUITS',
  vegetables: 'VEGETABLES',
  greens: 'LETTUCE & GREENS',
  herbs: 'HERBS',
  roots: 'POTATOES, ROOTS & ONIONS',
  other: 'OTHER',
};

/** What a fresh product holds. No photo, UPC or reference: it rotates too often for them. */
export interface ProduceData {
  /** Short item code from QuickBooks ("L24"), printed on estimates and invoices; may be empty. */
  code: string;
  /** "Avocado Hass #1", as it is printed. */
  name: string;
  /** Pack or size: "60 ct", "50 lbs", "by bunch". Empty when the name says it all. */
  unit: string;
  /**
   * A short note printed after the name on the price list ("California"), to tell apart two
   * items with the same name. Empty when there is none.
   */
  note: string;
  /**
   * The same note per brand, for an item with brands ("Queen Victoria": "California"): the list
   * shows them together, "Lettuce Iceberg (California / Canada)".
   */
  brandNotes: Readonly<Record<string, string>>;
  /**
   * The brands this item comes in ("Chiquita", "Del Monte"), for the warehouse only: the
   * physical count counts each one apart. Never printed for customers.
   */
  brands: readonly string[];
  /**
   * Cases per layer of a pallet ("base 10"), for an item without brands: a reference printed on
   * the count sheet, so the cold room is counted by layers. Null when not known.
   */
  palletBase: number | null;
  /** The same, per brand ("Queen Victoria": 10), for an item with brands. */
  brandBases: Readonly<Record<string, number>>;
  /**
   * A note for the team only ("Comes from Salinas; on the list say California"): shown in
   * Inventory and the item form, never printed or shown to customers. Empty when there is none.
   */
  internalNote: string;
  category: ProduceCategory;
  /** Price in USD; null while it has no price (it stays off the list). */
  price: number | null;
  /** Off: not sold for now, it never goes on the list. */
  active: boolean;
}

/** Document `produce/{id}`. */
export interface Produce extends Readonly<ProduceData> {
  readonly id: string;
  /** When the price last changed. */
  readonly priceUpdatedAt?: Timestamp | null;
  /**
   * The price before the last change (null: it had none). Undefined on items whose price has not
   * changed since the history started.
   */
  readonly previousPrice?: number | null;
  /** The USDA Miami line it is paired with (`UsdaLine.key`), on the Mercado USDA page. */
  readonly usdaKey?: string | null;
  /** Photos shared by every user, oldest first. */
  readonly photos?: readonly ProducePhotoRef[];
}

export const PRODUCE_COLLECTION = 'produce';

/** Longest values; `firestore.rules` checks the same limits. */
export const PRODUCE_MAX = {
  code: 20,
  name: 120,
  unit: 40,
  note: 40,
  brand: 40,
  brands: 10,
  internalNote: 300,
  palletBase: 999,
} as const;

/** A pallet base as typed: null when empty, NaN when it is not a whole number from 1 to 999. */
export function parseBase(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  if (!/^\d+$/.test(t)) return Number.NaN;
  const n = Number(t);
  return n >= 1 && n <= PRODUCE_MAX.palletBase ? n : Number.NaN;
}

function validBase(value: unknown): number | null {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= PRODUCE_MAX.palletBase
    ? value
    : null;
}

/** The pallet base of one brand of an item (or of the item, with no brand); null when unknown. */
export function palletBaseOf(
  p: Pick<Produce, 'palletBase' | 'brandBases'>,
  brand: string | null = null,
): number | null {
  if (brand !== null) {
    for (const [b, n] of Object.entries(p.brandBases)) if (sameBrand(b, brand)) return n;
  }
  return p.palletBase;
}

/** The bases worth storing: whole numbers, and only for the brands the item has. */
export function cleanBases(
  brands: readonly string[],
  bases: Readonly<Record<string, number>>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const brand of brands) {
    for (const [b, n] of Object.entries(bases)) {
      const v = validBase(n);
      if (v !== null && sameBrand(b, brand)) {
        out[brand] = v;
        break;
      }
    }
  }
  return out;
}

function cleanNote(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, PRODUCE_MAX.note);
}

/** The notes worth storing: tidy, not empty, and only for the brands the item has. */
export function cleanNotes(
  brands: readonly string[],
  notes: Readonly<Record<string, string>>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const brand of brands) {
    for (const [b, text] of Object.entries(notes)) {
      const note = typeof text === 'string' ? cleanNote(text) : '';
      if (note && sameBrand(b, brand)) {
        out[brand] = note;
        break;
      }
    }
  }
  return out;
}

/**
 * The note the list shows: the notes of its brands together ("California / Canada"), each once,
 * or the item's own note when no brand has one.
 */
export function listNote(p: {
  readonly note?: string;
  readonly brands?: readonly string[];
  readonly brandNotes?: Readonly<Record<string, string>>;
}): string {
  const notes: string[] = [];
  for (const brand of p.brands ?? []) {
    for (const [b, text] of Object.entries(p.brandNotes ?? {})) {
      const note = text.replace(/\s+/g, ' ').trim();
      if (note && sameBrand(b, brand) && !notes.some((n) => sameBrand(n, note))) notes.push(note);
    }
  }
  return notes.length ? notes.join(' / ') : (p.note ?? '');
}

/** One spacing and no doubles (ignoring case), as many as fit: the brands that get stored. */
export function cleanBrands(brands: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of brands) {
    const brand = raw.replace(/\s+/g, ' ').trim().slice(0, PRODUCE_MAX.brand);
    const key = fold(brand);
    if (!brand || seen.has(key)) continue;
    seen.add(key);
    out.push(brand);
    if (out.length === PRODUCE_MAX.brands) break;
  }
  return out;
}

/** Same brand, ignoring case and accents. */
export function sameBrand(a: string, b: string): boolean {
  return fold(a.trim()) === fold(b.trim());
}

/** A brand used on some items, and on how many. */
export interface BrandUse {
  readonly name: string;
  readonly count: number;
}

/** Every brand in use, A to Z, written as on its first item. */
export function brandsInUse(items: readonly Pick<Produce, 'brands'>[]): readonly BrandUse[] {
  const byKey = new Map<string, { name: string; count: number }>();
  for (const item of items) {
    for (const brand of item.brands) {
      const key = fold(brand);
      const use = byKey.get(key);
      if (use) use.count++;
      else byKey.set(key, { name: brand, count: 1 });
    }
  }
  return [...byKey.values()].sort((a, b) =>
    a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }),
  );
}

/** The brand filter: every item, one brand, or the items without any. */
export const NO_BRAND = '-';

export function meetsBrandFilter(p: Pick<Produce, 'brands'>, brand: string | null): boolean {
  if (!brand) return true;
  if (brand === NO_BRAND) return p.brands.length === 0;
  return p.brands.some((b) => sameBrand(b, brand));
}

/** "Lettuce Iceberg (California)": the name with its note, wherever one line must say it all. */
export function produceName(p: { readonly name: string } & Parameters<typeof listNote>[0]): string {
  const note = listNote(p);
  return note ? `${p.name} (${note})` : p.name;
}

/**
 * A note written inside the name, as the list used to be typed: "Lettuce Iceberg (California)"
 * gives the name and "California". Null when the name has no such ending.
 */
export function splitNameNote(name: string): { name: string; note: string } | null {
  const m = /^(.*\S)\s*\(([^()]+)\)\s*$/.exec(name.trim());
  if (!m) return null;
  const note = m[2].trim();
  if (!note || note.length > PRODUCE_MAX.note) return null;
  return { name: m[1].trim(), note };
}

export function isProduceCategory(value: unknown): value is ProduceCategory {
  return typeof value === 'string' && (PRODUCE_CATEGORIES as readonly string[]).includes(value);
}

function positiveOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function toBrandBases(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [brand, n] of Object.entries(raw as Record<string, unknown>)) {
    const v = validBase(n);
    if (brand.trim() && v !== null) out[brand] = v;
  }
  return out;
}

function toBrandNotes(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [brand, note] of Object.entries(raw as Record<string, unknown>)) {
    if (brand.trim() && typeof note === 'string' && note.trim()) out[brand] = note;
  }
  return out;
}

export function toProduce(id: string, data: Record<string, unknown>): Produce {
  const price = data['price'];
  return {
    id,
    code: typeof data['code'] === 'string' ? data['code'] : '',
    name: typeof data['name'] === 'string' ? data['name'] : '',
    unit: typeof data['unit'] === 'string' ? data['unit'] : '',
    note: typeof data['note'] === 'string' ? data['note'] : '',
    brandNotes: toBrandNotes(data['brandNotes']),
    brands: Array.isArray(data['brands'])
      ? data['brands'].filter((b): b is string => typeof b === 'string' && !!b.trim())
      : [],
    palletBase: validBase(data['palletBase']),
    brandBases: toBrandBases(data['brandBases']),
    internalNote: typeof data['internalNote'] === 'string' ? data['internalNote'] : '',
    category: isProduceCategory(data['category']) ? data['category'] : 'other',
    price: typeof price === 'number' && Number.isFinite(price) && price > 0 ? price : null,
    active: data['active'] !== false,
    priceUpdatedAt: (data['priceUpdatedAt'] as Timestamp | null | undefined) ?? null,
    ...('previousPrice' in data ? { previousPrice: positiveOrNull(data['previousPrice']) } : {}),
    ...(typeof data['usdaKey'] === 'string' && data['usdaKey'] ? { usdaKey: data['usdaKey'] } : {}),
    ...(Array.isArray(data['photos']) ? { photos: toPhotoRefs(data['photos']) } : {}),
  };
}

/** Text trimmed and the price rounded to cents (0 counts as no price): what gets stored. */
export function normalizeProduce(data: ProduceData): ProduceData {
  const price = data.price === null ? null : Math.round(data.price * 100) / 100;
  return {
    code: data.code.trim().toUpperCase(),
    name: data.name.trim(),
    unit: data.unit.trim(),
    note: data.note.replace(/\s+/g, ' ').trim(),
    brandNotes: cleanNotes(cleanBrands(data.brands), data.brandNotes),
    brands: cleanBrands(data.brands),
    // With brands, each brand has its own base.
    palletBase: data.brands.length ? null : validBase(data.palletBase),
    brandBases: cleanBases(cleanBrands(data.brands), data.brandBases),
    internalNote: data.internalNote
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
    category: data.category,
    price: price && price > 0 ? price : null,
    active: data.active,
  };
}

/** By group, then name and unit, the order of the screen and the PDF. */
export function compareProduce(a: Produce, b: Produce): number {
  return (
    PRODUCE_CATEGORIES.indexOf(a.category) - PRODUCE_CATEGORIES.indexOf(b.category) ||
    a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) ||
    listNote(a).localeCompare(listNote(b), 'en', { sensitivity: 'base' }) ||
    a.unit.localeCompare(b.unit, 'en', { numeric: true })
  );
}

/**
 * Code, name, note, unit and brands, ignoring case and accents: "jalapeno" finds "Jalapeño
 * Pepper", "chiquita" finds the bananas of that brand.
 */
export function matchesProduceSearch(
  p: Pick<Produce, 'code' | 'name' | 'unit'> &
    Partial<Pick<Produce, 'note' | 'brands' | 'brandNotes'>>,
  search: string,
): boolean {
  const words = fold(search).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const notes = [p.note ?? '', ...Object.values(p.brandNotes ?? {})].join(' ');
  const text = fold(`${p.code} ${p.name} ${notes} ${p.unit} ${(p.brands ?? []).join(' ')}`);
  return words.every((w) => text.includes(w));
}

/** What goes on the price list: active items with a price, or every active one when asked. */
export function priceListItems(
  all: readonly Produce[],
  includeUnpriced: boolean,
): readonly Produce[] {
  return all.filter((p) => p.active && (includeUnpriced || p.price !== null));
}

/** `Price_List_Elpidio_Jr_2026-12-07.pdf`. */
export function priceListFileName(date: string): string {
  return `Price_List_Elpidio_Jr_${date}.pdf`;
}

/** How the Prices table can be sorted. */
export const PRODUCE_SORTS = ['priced', 'group', 'recent', 'stale', 'price'] as const;
export type ProduceSort = (typeof PRODUCE_SORTS)[number];

export function isProduceSort(value: unknown): value is ProduceSort {
  return typeof value === 'string' && (PRODUCE_SORTS as readonly string[]).includes(value);
}

/** Sorts that keep the group titles (the others are one list across groups). */
export function sortKeepsGroups(sort: ProduceSort): boolean {
  return sort === 'priced' || sort === 'group';
}

function changedMs(p: Produce): number | null {
  return p.price === null ? null : (p.priceUpdatedAt?.toMillis?.() ?? null);
}

/** Nulls last, whatever the direction. */
function nullsLast(a: number | null, b: number | null, direction: 1 | -1): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return (a - b) * direction;
}

/**
 * A sort function for the Prices table; every sort ends with group, name and unit. 'priced'
 * puts every priced item before every unpriced one, each part by group.
 */
export function produceSorter(sort: ProduceSort): (a: Produce, b: Produce) => number {
  switch (sort) {
    case 'group':
      return compareProduce;
    case 'priced':
      return (a, b) => Number(a.price === null) - Number(b.price === null) || compareProduce(a, b);
    case 'recent':
      return (a, b) => nullsLast(changedMs(a), changedMs(b), -1) || compareProduce(a, b);
    case 'stale':
      return (a, b) => nullsLast(changedMs(a), changedMs(b), 1) || compareProduce(a, b);
    case 'price':
      return (a, b) => nullsLast(a.price, b.price, -1) || compareProduce(a, b);
  }
}

/** Filter by price. */
export type PriceFilter = 'all' | 'priced' | 'unpriced';

/** Quick filters, which add up (an item must meet all those on). */
export const PRODUCE_CHECKS = ['stale', 'week', 'noUnit', 'inactive'] as const;
export type ProduceCheck = (typeof PRODUCE_CHECKS)[number];

const DAY_MS = 86_400_000;
/** A price this many days old or more counts as old. */
export const STALE_DAYS = 30;

/** Days since the price last changed, or null without a price or a date. */
export function priceAgeDays(p: Produce, now: number): number | null {
  const ms = changedMs(p);
  return ms === null ? null : Math.floor((now - ms) / DAY_MS);
}

export function meetsCheck(p: Produce, check: ProduceCheck, now: number): boolean {
  switch (check) {
    case 'stale': {
      const age = priceAgeDays(p, now);
      return p.active && age !== null && age >= STALE_DAYS;
    }
    case 'week': {
      const age = priceAgeDays(p, now);
      return age !== null && age < 7;
    }
    case 'noUnit':
      return !p.unit.trim();
    case 'inactive':
      return !p.active;
  }
}

export function meetsPriceFilter(p: Produce, filter: PriceFilter): boolean {
  return filter === 'all' || (filter === 'priced') === (p.price !== null);
}

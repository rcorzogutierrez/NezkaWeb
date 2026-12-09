import type { Timestamp } from 'firebase/firestore';
import { fold } from '../clients/client';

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
}

export const PRODUCE_COLLECTION = 'produce';

/** Longest values; `firestore.rules` checks the same limits. */
export const PRODUCE_MAX = { code: 20, name: 120, unit: 40 } as const;

export function isProduceCategory(value: unknown): value is ProduceCategory {
  return typeof value === 'string' && (PRODUCE_CATEGORIES as readonly string[]).includes(value);
}

export function toProduce(id: string, data: Record<string, unknown>): Produce {
  const price = data['price'];
  return {
    id,
    code: typeof data['code'] === 'string' ? data['code'] : '',
    name: typeof data['name'] === 'string' ? data['name'] : '',
    unit: typeof data['unit'] === 'string' ? data['unit'] : '',
    category: isProduceCategory(data['category']) ? data['category'] : 'other',
    price: typeof price === 'number' && Number.isFinite(price) && price > 0 ? price : null,
    active: data['active'] !== false,
    priceUpdatedAt: (data['priceUpdatedAt'] as Timestamp | null | undefined) ?? null,
  };
}

/** Text trimmed and the price rounded to cents (0 counts as no price): what gets stored. */
export function normalizeProduce(data: ProduceData): ProduceData {
  const price = data.price === null ? null : Math.round(data.price * 100) / 100;
  return {
    code: data.code.trim().toUpperCase(),
    name: data.name.trim(),
    unit: data.unit.trim(),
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
    a.unit.localeCompare(b.unit, 'en', { numeric: true })
  );
}

/** Code, name and unit, ignoring case and accents: "jalapeno" finds "Jalapeño Pepper". */
export function matchesProduceSearch(
  p: Pick<Produce, 'code' | 'name' | 'unit'>,
  search: string,
): boolean {
  const words = fold(search).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = fold(`${p.code} ${p.name} ${p.unit}`);
  return words.every((w) => text.includes(w));
}

/** What goes on the price list: active items with a price, or every active one when asked. */
export function priceListItems(
  all: readonly Produce[],
  includeUnpriced: boolean,
): readonly Produce[] {
  return all.filter((p) => p.active && (includeUnpriced || p.price !== null));
}

/** `Price_List_Elpidio_Jr_2026-12-07.pdf`, or `.png` for the WhatsApp picture. */
export function priceListFileName(date: string, ext: 'pdf' | 'png' = 'pdf'): string {
  return `Price_List_Elpidio_Jr_${date}.${ext}`;
}

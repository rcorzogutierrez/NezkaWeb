import type { Timestamp } from 'firebase/firestore';
import { type SizeKind, isSizeKind } from './size';
import { fold } from '../clients/client';
import { CATEGORY_MAX_LENGTH } from './category';

/** Text fields of a product, as in the desktop app's product form. */
export const PRODUCT_TEXT_FIELDS = [
  'ref',
  /** The item code in QuickBooks ("NCHTJ"); kept apart from the Nezka Ref. */
  'code',
  'description',
  'upc',
  'size',
  'pack',
  'qtyPerPallet',
  'notes',
  'category',
  /** Short description for the product's page on the public website, in Spanish and English. */
  'webDescriptionEs',
  'webDescriptionEn',
  /** Ingredients exactly as printed on the pack, for the website. */
  'ingredients',
] as const;

export type ProductTextField = (typeof PRODUCT_TEXT_FIELDS)[number];

export type ProductData = Record<ProductTextField, string> & {
  pricePerBox: number;
  /**
   * Price of one unit typed by hand. 0 means automatic: the price per box ÷ the pack
   * (see `unitPrice`).
   */
  pricePerUnit: number;
  /** What one box weighs, in `boxWeightUnit`, as typed (exact). 0 when nobody typed it. */
  boxWeight: number;
  boxWeightUnit: WeightUnit;
  /**
   * The size as a number in `sizeUnit`; `size` is then its text ("3.52 oz"). 0 when `sizeUnit`
   * is `text` (a measure kept as typed) or empty (not sorted out yet).
   */
  sizeValue: number;
  sizeUnit: SizeKind;
  active: boolean;
  /** What the pack says it contains, for the website (codes from `ALLERGENS`, in that order). */
  allergens: readonly Allergen[];
};

/**
 * The major food allergens of US labels (FALCPA + sesame), in the order they are shown. The
 * website and `firestore.rules` use the same codes.
 */
export const ALLERGENS = [
  'milk',
  'egg',
  'wheat',
  'soy',
  'peanut',
  'treeNut',
  'sesame',
  'fish',
  'shellfish',
] as const;
export type Allergen = (typeof ALLERGENS)[number];

export function isAllergen(value: unknown): value is Allergen {
  return (ALLERGENS as readonly unknown[]).includes(value);
}

/** Known codes only, without repeats, in the order of `ALLERGENS`. */
export function cleanAllergens(values: readonly unknown[]): Allergen[] {
  return ALLERGENS.filter((a) => values.includes(a));
}

/** Units a weight can be typed in. */
export const WEIGHT_UNITS = ['lb', 'oz', 'kg', 'g'] as const;
export type WeightUnit = (typeof WEIGHT_UNITS)[number];
export const MAX_BOX_WEIGHT = 100_000;

export function isWeightUnit(value: unknown): value is WeightUnit {
  return (WEIGHT_UNITS as readonly unknown[]).includes(value);
}

/** Where the photo lives in Storage and the URL to show it. Empty strings when there is none. */
export interface ProductPhoto {
  readonly photoPath: string;
  readonly photoUrl: string;
  /** Small JPEG data URL of the same photo, for PDFs. */
  readonly photoThumb: string;
}

/** The two extra photos that only the website shows: the back of the pack and the case. */
export const EXTRA_PHOTOS = ['back', 'case'] as const;
export type ExtraPhoto = (typeof EXTRA_PHOTOS)[number];

/** Path in Storage and URL of each extra photo; empty strings when there is none. */
export interface ProductExtraPhotos {
  readonly photoBackPath: string;
  readonly photoBackUrl: string;
  readonly photoCasePath: string;
  readonly photoCaseUrl: string;
}

export const NO_EXTRA_PHOTOS: ProductExtraPhotos = {
  photoBackPath: '',
  photoBackUrl: '',
  photoCasePath: '',
  photoCaseUrl: '',
};

export const EXTRA_PHOTO_FIELDS = {
  back: { path: 'photoBackPath', url: 'photoBackUrl' },
  case: { path: 'photoCasePath', url: 'photoCaseUrl' },
} as const satisfies Record<
  ExtraPhoto,
  { path: keyof ProductExtraPhotos; url: keyof ProductExtraPhotos }
>;

/** Document `products/{id}`: an item of the catalog that can be quoted. */
export interface Product extends Readonly<ProductData>, ProductPhoto, ProductExtraPhotos {
  readonly id: string;
  readonly createdAt?: Timestamp;
  readonly updatedAt?: Timestamp;
}

export const PRODUCTS_COLLECTION = 'products';

/** Longest value per field; `firestore.rules` checks the same limits. */
export const PRODUCT_MAX_LENGTH: Record<ProductTextField, number> = {
  ref: 20,
  code: 20,
  description: 200,
  upc: 40,
  size: 60,
  pack: 40,
  qtyPerPallet: 40,
  notes: 2000,
  category: CATEGORY_MAX_LENGTH,
  webDescriptionEs: 300,
  webDescriptionEn: 300,
  ingredients: 2000,
};

export const MAX_PRICE = 1_000_000;

export function emptyProduct(): ProductData {
  const text = Object.fromEntries(PRODUCT_TEXT_FIELDS.map((f) => [f, ''])) as Record<
    ProductTextField,
    string
  >;
  return {
    ...text,
    pricePerBox: 0,
    pricePerUnit: 0,
    boxWeight: 0,
    boxWeightUnit: 'lb',
    sizeValue: 0,
    sizeUnit: '',
    active: true,
    allergens: [],
  };
}

export function toProduct(id: string, data: Record<string, unknown>): Product {
  const text = Object.fromEntries(
    PRODUCT_TEXT_FIELDS.map((f) => [f, typeof data[f] === 'string' ? data[f] : '']),
  ) as Record<ProductTextField, string>;
  const price = Number(data['pricePerBox']);
  const unit = Number(data['pricePerUnit'] ?? 0);
  const weight = Number(data['boxWeight'] ?? 0);
  const sizeValue = Number(data['sizeValue'] ?? 0);
  return {
    id,
    ...text,
    pricePerBox: Number.isFinite(price) ? price : 0,
    pricePerUnit: Number.isFinite(unit) ? unit : 0,
    boxWeight: Number.isFinite(weight) && weight > 0 ? weight : 0,
    boxWeightUnit: isWeightUnit(data['boxWeightUnit']) ? data['boxWeightUnit'] : 'lb',
    sizeValue: Number.isFinite(sizeValue) && sizeValue > 0 ? sizeValue : 0,
    sizeUnit: isSizeKind(data['sizeUnit']) ? data['sizeUnit'] : '',
    active: data['active'] !== false,
    photoPath: typeof data['photoPath'] === 'string' ? data['photoPath'] : '',
    photoUrl: typeof data['photoUrl'] === 'string' ? data['photoUrl'] : '',
    photoThumb: typeof data['photoThumb'] === 'string' ? data['photoThumb'] : '',
    allergens: Array.isArray(data['allergens']) ? cleanAllergens(data['allergens']) : [],
    photoBackPath: typeof data['photoBackPath'] === 'string' ? data['photoBackPath'] : '',
    photoBackUrl: typeof data['photoBackUrl'] === 'string' ? data['photoBackUrl'] : '',
    photoCasePath: typeof data['photoCasePath'] === 'string' ? data['photoCasePath'] : '',
    photoCaseUrl: typeof data['photoCaseUrl'] === 'string' ? data['photoCaseUrl'] : '',
    createdAt: data['createdAt'] as Timestamp | undefined,
    updatedAt: data['updatedAt'] as Timestamp | undefined,
  };
}

/** Text trimmed and the price rounded to cents: what gets stored. */
export function normalizeProduct(data: ProductData): ProductData {
  const text = Object.fromEntries(PRODUCT_TEXT_FIELDS.map((f) => [f, data[f].trim()])) as Record<
    ProductTextField,
    string
  >;
  return {
    ...text,
    pricePerBox: Math.round(data.pricePerBox * 100) / 100,
    pricePerUnit: Math.round(data.pricePerUnit * 100) / 100,
    // Kept as typed (up to 4 decimals), never converted, so the value stays exact.
    boxWeight: data.boxWeight > 0 ? Math.round(data.boxWeight * 10_000) / 10_000 : 0,
    boxWeightUnit: data.boxWeightUnit,
    sizeValue: data.sizeValue > 0 ? Math.round(data.sizeValue * 10_000) / 10_000 : 0,
    sizeUnit: data.sizeUnit,
    active: data.active,
    allergens: cleanAllergens(data.allergens),
  };
}

/** UPC as compared for duplicates: "0 12345-67890 5" equals "012345678905". */
export function normalizeUpc(upc: string): string {
  return upc.replace(/[\s-]/g, '');
}

/** References as compared for duplicates: "A-7 " equals "a-7". */
export function sameRef(a: string, b: string): boolean {
  const x = a.trim().toLowerCase();
  return !!x && x === b.trim().toLowerCase();
}

/**
 * What a product becomes when a new entry with its reference replaces it: the new values win,
 * but a field left empty (or a price of 0) keeps what the product had, so nothing is lost.
 */
export function replaceProduct(current: ProductData, incoming: ProductData): ProductData {
  const text = Object.fromEntries(
    PRODUCT_TEXT_FIELDS.map((f) => [f, incoming[f].trim() ? incoming[f] : current[f]]),
  ) as Record<ProductTextField, string>;
  const newPrice = incoming.pricePerBox > 0;
  return {
    ...text,
    pricePerBox: newPrice ? incoming.pricePerBox : current.pricePerBox,
    // A new price per box brings its own price per unit, automatic (0) or typed.
    pricePerUnit:
      newPrice || incoming.pricePerUnit > 0 ? incoming.pricePerUnit : current.pricePerUnit,
    ...(incoming.boxWeight > 0
      ? { boxWeight: incoming.boxWeight, boxWeightUnit: incoming.boxWeightUnit }
      : { boxWeight: current.boxWeight, boxWeightUnit: current.boxWeightUnit }),
    // The size comes with its unit: both from the entry that brought the size text.
    ...(incoming.size.trim()
      ? { sizeValue: incoming.sizeValue, sizeUnit: incoming.sizeUnit }
      : { sizeValue: current.sizeValue, sizeUnit: current.sizeUnit }),
    active: incoming.active,
    allergens: incoming.allergens.length ? incoming.allergens : current.allergens,
  };
}

/** Numeric references first, in numeric order (2 before 10), like the desktop app. */
export function compareRefs(a: Pick<Product, 'ref' | 'description'>, b: typeof a): number {
  const na = /^\d+$/.test(a.ref) ? Number(a.ref) : null;
  const nb = /^\d+$/.test(b.ref) ? Number(b.ref) : null;
  if (na !== null && nb !== null && na !== nb) return na - nb;
  if (na !== null && nb === null) return -1;
  if (na === null && nb !== null) return 1;
  return a.ref.localeCompare(b.ref) || fold(a.description).localeCompare(fold(b.description));
}

/** What still has to be asked for before the product is complete. */
export type MissingInfo = 'upc' | 'photo' | 'price' | 'size' | 'pack' | 'pallet' | 'boxWeight';
export const MISSING_INFO: readonly MissingInfo[] = [
  'upc',
  'photo',
  'price',
  'size',
  'pack',
  'pallet',
  'boxWeight',
];

const UPC_PENDING = /UPC POR CONFIRMAR/i;

/** Whether the notes still say the UPC has to be confirmed. */
export function upcPendingInNotes(notes: string): boolean {
  return UPC_PENDING.test(notes);
}

/**
 * The notes without the "UPC por confirmar" lines. Saving a product with its UPC filled in is
 * the confirmation, so the reminder goes away with it.
 */
export function withoutUpcPending(notes: string): string {
  return notes
    .split('\n')
    .filter((line) => !UPC_PENDING.test(line))
    .join('\n')
    .trim();
}

export function missingInfo(p: Product): MissingInfo[] {
  const missing: MissingInfo[] = [];
  if (!p.upc.trim()) missing.push('upc');
  if (!p.size.trim()) missing.push('size');
  if (!p.pack.trim()) missing.push('pack');
  if (!p.qtyPerPallet.trim()) missing.push('pallet');
  if (!p.pricePerBox) missing.push('price');
  if (!p.photoUrl) missing.push('photo');
  if (!p.boxWeight) missing.push('boxWeight');
  return missing;
}

/**
 * Whether the product matches every word typed in a search box.
 *
 * - One to three digits ("5", "05", "105") is a reference: it matches only that Ref., so a UPC
 *   or a description that merely contains those digits does not show up.
 * - Four or five digits match the start of the UPC, or the text (description, size, notes).
 * - Six digits or more match anywhere in the UPC (spaces and dashes ignored) or the text.
 * - Any other word matches anywhere in the ref, QuickBooks code, description, UPC, size or notes.
 */
export function matchesProductSearch(p: Product, search: string): boolean {
  const words = fold(search).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = fold([p.description, p.size, p.notes].join(' '));
  const upc = normalizeUpc(p.upc);
  const haystack = fold([p.ref, p.code, p.description, p.upc, upc, p.size, p.notes].join(' '));
  return words.every((w) => {
    const digits = /^(\d+)\.?$/.exec(w)?.[1];
    if (!digits) return haystack.includes(w);
    if (digits.length <= 3) return /^\d+$/.test(p.ref.trim()) && Number(p.ref) === Number(digits);
    if (digits.length < 6) return upc.startsWith(digits) || text.includes(digits);
    return upc.includes(digits) || text.includes(digits);
  });
}

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export function formatMoney(value: number): string {
  return money.format(value);
}

/**
 * Price typed in the form: "24", "24.5", "$1,234.50". Empty means 0. Returns null when it is
 * not a price.
 */
/** A box weight as typed: "12.5" or "1,250.75" (up to 4 decimals). Empty is 0 (none). */
export function parseWeight(text: string): number | null {
  const clean = text.trim().replace(/,(?=\d{3}(\D|$))/g, '');
  if (!clean) return 0;
  if (!/^\d+(\.\d{1,4})?$/.test(clean)) return null;
  const value = Number(clean);
  return value < MAX_BOX_WEIGHT ? value : null;
}

/** A stored weight back as text for the form, without trailing zeros: 12.5, not 12.5000. */
export function weightText(value: number): string {
  return value > 0 ? String(value) : '';
}

export function parsePrice(text: string): number | null {
  const clean = text
    .trim()
    .replace(/^\$\s*/, '')
    .replace(/,(?=\d{3}(\D|$))/g, '');
  if (!clean) return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const value = Number(clean);
  return value < MAX_PRICE ? value : null;
}

/** The price as it is shown in the form field: "24.00", or empty for 0. */
/**
 * Price per box divided by the units in it, when the pack is a plain number of units
 * ("24", not "4/750PC"): the suggestion for the price per unit. Null when it cannot be worked out.
 */
export function unitPriceFromBox(pricePerBox: number, pack: string): number | null {
  const units = /^\s*(\d+)\s*$/.exec(pack)?.[1];
  if (!units || !pricePerBox || Number(units) <= 0) return null;
  return Math.round((pricePerBox / Number(units)) * 100) / 100;
}

/** The price per unit to show: the one typed by hand, else the price per box ÷ the pack. */
export function unitPrice(p: Pick<ProductData, 'pricePerUnit' | 'pricePerBox' | 'pack'>): number {
  return p.pricePerUnit || unitPriceFromBox(p.pricePerBox, p.pack) || 0;
}

export function priceText(value: number): string {
  return value ? value.toFixed(2) : '';
}

/**
 * Already in the web app: same description and the same UPC or reference. The description is
 * always part of it, because the desktop catalog has different products sharing a UPC.
 */
export function productKey(p: Pick<ProductData, 'ref' | 'upc' | 'description'>): string[] {
  const description = fold(p.description);
  const keys = [`ref:${fold(p.ref)}|${description}`];
  const upc = normalizeUpc(p.upc);
  if (upc) keys.push(`upc:${upc}|${description}`);
  return keys;
}

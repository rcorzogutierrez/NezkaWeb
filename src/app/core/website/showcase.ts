import type { Timestamp } from 'firebase/firestore';
import { type Allergen, type Product, cleanAllergens, compareRefs } from '../products/product';

/**
 * Document `public/nezka`: the only thing in Firestore that anyone can read, without signing in.
 * The public website (elpidiojrproduce.us) shows the Nezka products from it. It holds only what
 * a customer may see: never notes, UPC, costs, clients or who edited what.
 */
export const SHOWCASE_COLLECTION = 'public';
export const SHOWCASE_ID = 'nezka';

/** The most products one publication takes (`firestore.rules` checks the same limit). */
export const SHOWCASE_MAX_ITEMS = 2000;

/** One product as the website sees it. `price` (per box) is left out when prices are hidden. */
export interface ShowcaseItem {
  readonly ref: string;
  readonly description: string;
  readonly size: string;
  readonly pack: string;
  /** Boxes per pallet, as typed in the product (empty when not known). */
  readonly pallet: string;
  readonly photoUrl: string;
  readonly price?: number;
  /**
   * For the product's own page on the website. Each one is left out when empty, so the
   * document stays small and the page hides what is missing.
   */
  readonly descriptionEs?: string;
  readonly descriptionEn?: string;
  readonly ingredients?: string;
  readonly allergens?: readonly Allergen[];
  readonly photoBackUrl?: string;
  readonly photoCaseUrl?: string;
}

/** The fields of `ShowcaseItem` that only the product's page shows. */
export const SHOWCASE_PAGE_FIELDS = [
  'descriptionEs',
  'descriptionEn',
  'ingredients',
  'allergens',
  'photoBackUrl',
  'photoCaseUrl',
] as const;

type PageFields = Pick<ShowcaseItem, (typeof SHOWCASE_PAGE_FIELDS)[number]>;

/** The page fields that have something, from a product. */
function pageFields(p: Product): PageFields {
  const page: { -readonly [K in keyof PageFields]: PageFields[K] } = {};
  const descriptionEs = p.webDescriptionEs.trim();
  const descriptionEn = p.webDescriptionEn.trim();
  const ingredients = p.ingredients.trim();
  if (descriptionEs) page.descriptionEs = descriptionEs;
  if (descriptionEn) page.descriptionEn = descriptionEn;
  if (ingredients) page.ingredients = ingredients;
  if (p.allergens.length) page.allergens = cleanAllergens(p.allergens);
  if (p.photoBackUrl) page.photoBackUrl = p.photoBackUrl;
  if (p.photoCaseUrl) page.photoCaseUrl = p.photoCaseUrl;
  return page;
}

/** Same page fields on both sides (to tell whether publishing would change the page). */
export function samePageFields(a: ShowcaseItem, b: ShowcaseItem): boolean {
  return SHOWCASE_PAGE_FIELDS.every((f) => {
    const x = a[f];
    const y = b[f];
    const asText = (v: typeof x) => (Array.isArray(v) ? v.join(',') : (v ?? ''));
    return asText(x) === asText(y);
  });
}

export interface Showcase {
  readonly items: readonly ShowcaseItem[];
  readonly showPrices: boolean;
  readonly publishedAt?: Timestamp;
}

/** Why a product stays off the website. */
export type ShowcaseSkip = 'inactive' | 'noRef' | 'duplicateRef';

/** What one publication will put on the website, and what it leaves out. */
export interface ShowcasePlan {
  readonly items: readonly ShowcaseItem[];
  /** Active products that go out without a price while prices are shown. */
  readonly withoutPrice: number;
  readonly skipped: ReadonlyMap<ShowcaseSkip, number>;
}

/**
 * The products the website shows: active ones with a reference and a description, in catalog
 * order. Only the fields listed in `ShowcaseItem` are copied, so nothing internal can leak.
 */
export function planShowcase(products: readonly Product[], showPrices: boolean): ShowcasePlan {
  const skipped = new Map<ShowcaseSkip, number>();
  const skip = (why: ShowcaseSkip) => skipped.set(why, (skipped.get(why) ?? 0) + 1);
  const seen = new Set<string>();
  const items: ShowcaseItem[] = [];
  let withoutPrice = 0;
  for (const p of [...products].sort(compareRefs)) {
    const ref = p.ref.trim();
    if (!p.active) {
      skip('inactive');
      continue;
    }
    if (!ref || !p.description.trim()) {
      skip('noRef');
      continue;
    }
    // The website joins its photos and names by Ref., so a repeated one would be ambiguous.
    const key = ref.toLowerCase();
    if (seen.has(key)) {
      skip('duplicateRef');
      continue;
    }
    seen.add(key);
    const item: ShowcaseItem = {
      ref,
      description: p.description.trim(),
      size: p.size.trim(),
      pack: p.pack.trim(),
      pallet: p.qtyPerPallet.trim(),
      photoUrl: p.photoUrl,
      ...pageFields(p),
    };
    if (showPrices && p.pricePerBox > 0) {
      items.push({ ...item, price: Math.round(p.pricePerBox * 100) / 100 });
    } else {
      if (showPrices) withoutPrice++;
      items.push(item);
    }
  }
  return { items: items.slice(0, SHOWCASE_MAX_ITEMS), withoutPrice, skipped };
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Reads `public/nezka` defensively: anything malformed is dropped. */
export function toShowcase(data: Record<string, unknown>): Showcase {
  const raw = Array.isArray(data['items']) ? (data['items'] as unknown[]) : [];
  const items = raw.flatMap((entry): ShowcaseItem[] => {
    if (!entry || typeof entry !== 'object') return [];
    const e = entry as Record<string, unknown>;
    const ref = text(e['ref']);
    if (!ref) return [];
    const item: { -readonly [K in keyof ShowcaseItem]: ShowcaseItem[K] } = {
      ref,
      description: text(e['description']),
      size: text(e['size']),
      pack: text(e['pack']),
      pallet: text(e['pallet']),
      photoUrl: text(e['photoUrl']),
    };
    for (const f of ['descriptionEs', 'descriptionEn', 'ingredients'] as const) {
      if (text(e[f])) item[f] = text(e[f]);
    }
    const allergens = Array.isArray(e['allergens']) ? cleanAllergens(e['allergens']) : [];
    if (allergens.length) item.allergens = allergens;
    for (const f of ['photoBackUrl', 'photoCaseUrl'] as const) {
      if (text(e[f])) item[f] = text(e[f]);
    }
    const price = e['price'];
    return [typeof price === 'number' && price > 0 ? { ...item, price } : item];
  });
  return {
    items,
    showPrices: data['showPrices'] === true,
    publishedAt: data['publishedAt'] as Timestamp | undefined,
  };
}

/**
 * The size of one unit of a product (its net weight or volume) as a number and a unit, instead
 * of free text such as "3.52OZ (100GR)". The other units are worked out, never typed twice.
 * Sizes that are not a weight or a volume (bags "11.5X6.5X21", film "70G 16”X1000") stay as text.
 */

export const SIZE_UNITS = ['g', 'kg', 'oz', 'lb', 'ml', 'L', 'fl oz'] as const;
export type SizeUnit = (typeof SIZE_UNITS)[number];
/** `text`: a measure kept as typed. Empty: not sorted out yet (products saved before). */
export type SizeKind = SizeUnit | 'text' | '';
export const SIZE_KINDS: readonly (SizeUnit | 'text')[] = [...SIZE_UNITS, 'text'];
export const MAX_SIZE_VALUE = 1_000_000;

export function isSizeKind(value: unknown): value is SizeKind {
  return value === '' || (SIZE_KINDS as readonly unknown[]).includes(value);
}

/** Exact factors: grams for weights, millilitres for volumes. */
const GRAMS: Partial<Record<SizeUnit, number>> = {
  g: 1,
  kg: 1000,
  oz: 28.349523125,
  lb: 453.59237,
};
const MILLILITRES: Partial<Record<SizeUnit, number>> = {
  ml: 1,
  L: 1000,
  'fl oz': 29.5735295625,
};

/** A number for people: up to 2 decimals (3 below 1), with thousands separators. */
export function formatAmount(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: value < 1 ? 3 : 2 });
}

/** What the size field shows and stores: "3.52 oz", "250 g", "13.5 fl oz". */
export function sizeText(value: number, unit: SizeUnit): string {
  return `${formatAmount(value)} ${unit}`;
}

/** `value` in another unit of the same kind (weight or volume), or null when they differ. */
export function convertSize(value: number, from: SizeUnit, to: SizeUnit): number | null {
  const table = GRAMS[from] !== undefined ? GRAMS : MILLILITRES;
  const a = table[from];
  const b = table[to];
  return a === undefined || b === undefined ? null : (value * a) / b;
}

/** The same size in the other units that make sense: "99.79 g · 0.22 lb" for 3.52 oz. */
export function sizeConversions(value: number, unit: SizeUnit): string {
  const targets: SizeUnit[] =
    GRAMS[unit] !== undefined
      ? (['oz', 'g', 'lb', 'kg'] as SizeUnit[]).filter(
          (u) => !((unit === 'g' || unit === 'oz') && u === 'kg' && value * GRAMS[unit]! < 1000),
        )
      : ['fl oz', 'ml', 'L'];
  return targets
    .filter((u) => u !== unit)
    .map((u) => sizeText(convertSize(value, unit, u)!, u))
    .join(' · ');
}

/**
 * Millilitres for a size in ounces of weight, read as fluid ounces: many liquids are labelled in
 * plain "oz". Only an approximation (it holds for water and juices, not for oil or honey), so the
 * form says "if it is a liquid". Null for any other unit.
 */
export function ozAsMillilitres(value: number, unit: SizeUnit): string | null {
  return unit === 'oz' ? sizeText(convertSize(value, 'fl oz', 'ml')!, 'ml') : null;
}

/** How a size typed as free text reads. */
export type SizeReading =
  /** One weight or volume: "250GR", "28 OZ". */
  | { readonly kind: 'one'; readonly value: number; readonly unit: SizeUnit }
  /** Two units that agree: the first one stays, the other is checked. */
  | {
      readonly kind: 'two';
      readonly value: number;
      readonly unit: SizeUnit;
      readonly written: number;
      readonly writtenUnit: SizeUnit;
      readonly worked: number;
    }
  /** A measure, not a weight: kept as text. */
  | { readonly kind: 'measure' }
  /** For a person to decide: empty, per piece, volume and weight mixed, or two that disagree. */
  | { readonly kind: 'review'; readonly why: 'empty' | 'pieces' | 'mixed' | 'mismatch' };

const UNIT_WORDS: Record<string, SizeUnit> = {
  GR: 'g',
  G: 'g',
  KG: 'kg',
  LB: 'lb',
  LBS: 'lb',
  OZ: 'oz',
  ML: 'ml',
  L: 'L',
  FLOZ: 'fl oz',
};
const AMOUNT = /(\d+(?:\.\d+)?)\s*(FL\.?\s*OZ|OZ|GR|G|KG|LBS|LB|ML|L)\b/g;

/** Reads a size written by hand: "3.52OZ (100GR)", "250GR", "11.5X6.5X21", "10GR X 12PC". */
export function readSize(text: string): SizeReading {
  const s = text.trim().toUpperCase().replace(/,/g, '.');
  if (!s) return { kind: 'review', why: 'empty' };
  const compact = s.replace(/\s+/g, '');
  if (/X\d+(PC|PCS)\b/.test(compact)) return { kind: 'review', why: 'pieces' };
  if (/\dX\d|CM\b|[”"″]/.test(compact)) return { kind: 'measure' };
  const amounts = [...s.matchAll(AMOUNT)].map((m) => ({
    value: Number(m[1]),
    unit: UNIT_WORDS[m[2].replace(/[\s.]/g, '')],
  }));
  // Anything besides the amounts and brackets means it is not a plain size.
  const rest = s.replace(AMOUNT, '').replace(/[()\s]/g, '');
  if (!amounts.length || rest || amounts.some((a) => !(a.value > 0))) {
    return { kind: 'measure' };
  }
  const [first, second] = amounts;
  if (amounts.length === 1) return { kind: 'one', ...first };
  if (amounts.length > 2) return { kind: 'review', why: 'mismatch' };
  const worked = convertSize(first.value, first.unit, second.unit);
  if (worked === null) return { kind: 'review', why: 'mixed' };
  if (Math.abs(worked - second.value) / second.value > 0.02) {
    return { kind: 'review', why: 'mismatch' };
  }
  return {
    kind: 'two',
    value: first.value,
    unit: first.unit,
    written: second.value,
    writtenUnit: second.unit,
    worked,
  };
}

/** A size typed in the form: a positive number with up to 4 decimals, or null. */
export function parseSizeValue(text: string): number | null {
  const clean = text.trim().replace(/,(?=\d{3}(\D|$))/g, '');
  if (!/^\d+(\.\d{1,4})?$/.test(clean)) return null;
  const value = Number(clean);
  return value > 0 && value < MAX_SIZE_VALUE ? value : null;
}

/** A product's size sorted out: what it becomes, and the check when it had two units. */
export interface SizeChange<P> {
  readonly product: P;
  /** one: only how it is written changes; two: had two units; measure: stays as it is. */
  readonly kind: 'one' | 'two' | 'measure';
  /** The same size in its other units, worked out ("" for measures). */
  readonly others: string;
  readonly size: string;
  readonly sizeValue: number;
  readonly sizeUnit: SizeUnit | 'text';
  /** Two units: the second one worked out from the first, next to what was written. */
  readonly check: { readonly worked: string; readonly written: string } | null;
}

export interface SizeReview<P> {
  readonly product: P;
  readonly why: 'empty' | 'pieces' | 'mixed' | 'mismatch';
}

/**
 * For the products saved before sizes had a unit: the change each one gets (one unit; two units
 * that agree, keeping the first; measures kept as text) and those left for a person to decide.
 * Nothing is written here.
 */
export function sortOutSizes<P extends { readonly size: string; readonly sizeUnit: SizeKind }>(
  products: readonly P[],
): { changes: SizeChange<P>[]; review: SizeReview<P>[] } {
  const changes: SizeChange<P>[] = [];
  const review: SizeReview<P>[] = [];
  for (const product of products) {
    if (product.sizeUnit) continue;
    const read = readSize(product.size);
    if (read.kind === 'review') {
      review.push({ product, why: read.why });
    } else if (read.kind === 'measure') {
      changes.push({
        product,
        kind: 'measure',
        others: '',
        size: product.size.trim(),
        sizeValue: 0,
        sizeUnit: 'text',
        check: null,
      });
    } else {
      changes.push({
        product,
        kind: read.kind,
        others: sizeConversions(read.value, read.unit),
        size: sizeText(read.value, read.unit),
        sizeValue: read.value,
        sizeUnit: read.unit,
        check:
          read.kind === 'two'
            ? {
                worked: sizeText(read.worked, read.writtenUnit),
                written: sizeText(read.written, read.writtenUnit),
              }
            : null,
      });
    }
  }
  return { changes, review };
}

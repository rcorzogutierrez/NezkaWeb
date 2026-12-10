import type { LengthUnit, Product, WeightUnit } from '../products/product';
import type { EstimateLine } from './estimate';

/** Exact definitions: 1 lb = 453.59237 g and 1 oz = 1/16 lb = 28.349523125 g. */
export const GRAMS_PER_POUND = 453.59237;
export const GRAMS_PER_UNIT: Record<WeightUnit, number> = {
  lb: GRAMS_PER_POUND,
  oz: GRAMS_PER_POUND / 16,
  kg: 1000,
  g: 1,
};

/** A weight in every unit, from the value typed in one of them. Rounded only when shown. */
export function convertWeight(value: number, unit: WeightUnit): Record<WeightUnit, number> {
  const grams = value * GRAMS_PER_UNIT[unit];
  return {
    lb: grams / GRAMS_PER_UNIT.lb,
    oz: grams / GRAMS_PER_UNIT.oz,
    kg: grams / GRAMS_PER_UNIT.kg,
    g: grams,
  };
}
const GRAMS_PER = { OZ: 28.349523125, GR: 1, G: 1, KG: 1000, LB: GRAMS_PER_POUND } as const;

/** A weight for people: up to 2 decimals (4 below 1), with thousands separators. */
export function formatWeight(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: value < 1 ? 4 : 2 });
}

/**
 * Grams of one unit, read from a product's size: "28 OZ", "250GR", "2.72KG (96OZ)", "20LB",
 * "6.67OZ (189GR)" (the grams in brackets win), "10GR X 12PC" (12 pieces of 10 g) and produce
 * units such as "50 lbs". Null when the size is not a weight: liquids ("946ML", "13.5 FL OZ"),
 * sizes in centimetres or inches, counts ("24 ct") or nothing at all.
 */
export function unitGrams(size: string): number | null {
  const s = size
    .toUpperCase()
    .replace(/,/g, '.')
    .replace(/\bLBS\b/g, 'LB');
  const inBrackets = /\(\s*(\d+(?:\.\d+)?)\s*(GR|G|KG)\s*\)/.exec(s);
  if (inBrackets) return Number(inBrackets[1]) * GRAMS_PER[inBrackets[2] as 'GR' | 'G' | 'KG'];
  if (/\bML\b|\d\s*ML|FL\.?\s*OZ/.test(s)) return null;
  const pieces = /^\s*(\d+(?:\.\d+)?)\s*(OZ|GR|G|KG|LB)\s*X\s*(\d+)\s*(PC|PCS|CT)?\s*$/.exec(s);
  if (pieces) {
    return Number(pieces[1]) * GRAMS_PER[pieces[2] as keyof typeof GRAMS_PER] * Number(pieces[3]);
  }
  const plain = /^\s*(\d+(?:\.\d+)?)\s*(OZ|GR|G|KG|LB)\s*(\([^)]*\))?\s*$/.exec(s);
  if (!plain) return null;
  const grams = Number(plain[1]) * GRAMS_PER[plain[2] as keyof typeof GRAMS_PER];
  return grams > 0 ? grams : null;
}

/**
 * Units in one box, from the pack: "6", "24". Null for packs whose meaning is not clear
 * ("4/24PC", "700PC", "50CT"), since the size may be per piece or per bag. Produce lines
 * have no pack: their size is already the whole unit sold ("50 lbs").
 */
export function packUnits(line: Pick<EstimateLine, 'kind' | 'pack'>): number | null {
  const pack = line.pack.trim();
  if (!pack) return line.kind === 'produce' ? 1 : null;
  if (!/^\d+$/.test(pack)) return null;
  const n = Number(pack);
  return n > 0 ? n : null;
}

/**
 * Gross grams of one box: what the box weighs with its carton, as typed on the product from the
 * supplier's list. Produce lines are sold by weight ("50 lbs"), so the size is what they weigh.
 * Null when nobody typed it: the gross weight never falls back to the contents.
 */
export function grossBoxGrams(line: WeightLine): number | null {
  if (line.boxWeight && line.boxWeight > 0) {
    return line.boxWeight * GRAMS_PER_UNIT[line.boxWeightUnit ?? 'lb'];
  }
  return line.kind === 'produce' ? contentGrams(line) : null;
}

/**
 * Net grams of one box: the contents, typed on the product or else worked out from
 * size × pack. Null when neither is known. Never taken from the gross weight.
 */
export function netBoxGrams(line: WeightLine): number | null {
  if (line.netWeight && line.netWeight > 0) {
    return line.netWeight * GRAMS_PER_UNIT[line.netWeightUnit ?? 'lb'];
  }
  return contentGrams(line);
}

export type WeightLine = Pick<EstimateLine, 'kind' | 'size' | 'pack'> &
  Partial<Pick<EstimateLine, 'boxWeight' | 'boxWeightUnit' | 'netWeight' | 'netWeightUnit'>> &
  Partial<BoxSize>;

/** Outside size of a box, as on the product. */
export interface BoxSize {
  readonly boxLength: number;
  readonly boxWidth: number;
  readonly boxHeight: number;
  readonly boxDimUnit: LengthUnit;
}

export const CM_PER_UNIT: Record<LengthUnit, number> = { in: 2.54, cm: 1 };
/** Exact: 1 ft = 30.48 cm. */
export const CUBIC_CM_PER_CUBIC_FOOT = 30.48 ** 3;

/** Cubic centimetres of one box, or null when a side is missing. */
export function boxCubicCm(box: Partial<BoxSize>): number | null {
  const { boxLength: l, boxWidth: w, boxHeight: h } = box;
  if (!l || !w || !h || l <= 0 || w <= 0 || h <= 0) return null;
  const cm = CM_PER_UNIT[box.boxDimUnit ?? 'in'];
  return l * cm * (w * cm) * (h * cm);
}

/** Contents of one box from size × pack, ignoring a typed box weight. */
export function contentGrams(line: Pick<EstimateLine, 'kind' | 'size' | 'pack'>): number | null {
  const grams = unitGrams(line.size);
  const units = packUnits(line);
  return grams === null || units === null ? null : grams * units;
}

export interface WeightTotal {
  readonly kg: number;
  readonly lb: number;
  /** Lines with boxes whose weight is unknown, so the total leaves them out. */
  readonly missing: readonly Pick<EstimateLine, 'ref' | 'description'>[];
}

export interface VolumeTotal {
  readonly m3: number;
  readonly ft3: number;
  /** Lines with boxes whose product has no box size, so the total leaves them out. */
  readonly missing: readonly Pick<EstimateLine, 'ref' | 'description'>[];
}

export interface WeightTotals {
  /** With the cartons: what customs asks for. */
  readonly gross: WeightTotal;
  /** Contents only. */
  readonly net: WeightTotal;
  /** Space the boxes take (cubicaje). */
  readonly volume: VolumeTotal;
}

type TotalLine = WeightLine & Pick<EstimateLine, 'boxes' | 'ref' | 'description'>;

function total(lines: readonly TotalLine[], perBox: (l: TotalLine) => number | null): WeightTotal {
  let grams = 0;
  const missing: Pick<EstimateLine, 'ref' | 'description'>[] = [];
  for (const line of lines) {
    if (line.boxes <= 0) continue;
    const g = perBox(line);
    if (g === null) missing.push({ ref: line.ref, description: line.description });
    else grams += g * line.boxes;
  }
  return {
    kg: Math.round(grams / 100) / 10,
    lb: Math.round((grams / GRAMS_PER_POUND) * 10) / 10,
    missing,
  };
}

/** Gross and net weight of the goods on an estimate or invoice, each on its own. */
export function weightTotals(lines: readonly TotalLine[]): WeightTotals {
  let cc = 0;
  const missing: Pick<EstimateLine, 'ref' | 'description'>[] = [];
  for (const line of lines) {
    if (line.boxes <= 0) continue;
    const v = boxCubicCm(line);
    if (v === null) missing.push({ ref: line.ref, description: line.description });
    else cc += v * line.boxes;
  }
  return {
    gross: total(lines, grossBoxGrams),
    net: total(lines, netBoxGrams),
    volume: {
      m3: Math.round(cc / 10_000) / 100,
      ft3: Math.round((cc / CUBIC_CM_PER_CUBIC_FOOT) * 10) / 10,
      missing,
    },
  };
}

/**
 * Lines added before their product had a weight get the one the catalog has now, so a weight
 * typed today also counts on estimates and invoices made earlier. Gross and net are filled
 * separately; the box size (for the volume) is always today's.
 */
export function withCatalogWeights<L extends WeightLine & Pick<EstimateLine, 'productId'>>(
  lines: readonly L[],
  catalog: ReadonlyMap<
    string,
    Pick<Product, 'boxWeight' | 'boxWeightUnit' | 'netWeight' | 'netWeightUnit'> & Partial<BoxSize>
  >,
): L[] {
  return lines.map((l) => {
    const p = l.productId ? catalog.get(l.productId) : undefined;
    if (!p) return l;
    let out = l;
    if (!l.boxWeight && p.boxWeight) {
      out = { ...out, boxWeight: p.boxWeight, boxWeightUnit: p.boxWeightUnit };
    }
    if (!l.netWeight && p.netWeight) {
      out = { ...out, netWeight: p.netWeight, netWeightUnit: p.netWeightUnit };
    }
    // The box size always comes from the catalog: lines do not keep it.
    if (boxCubicCm(p) !== null) {
      out = {
        ...out,
        boxLength: p.boxLength,
        boxWidth: p.boxWidth,
        boxHeight: p.boxHeight,
        boxDimUnit: p.boxDimUnit,
      };
    }
    return out;
  });
}

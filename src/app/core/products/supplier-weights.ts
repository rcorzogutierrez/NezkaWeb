import { CM_PER_UNIT, convertWeight } from '../estimates/weight';
import { type Product, MAX_BOX_WEIGHT } from './product';

/** One row of the list: gross pounds and, when the list has all three, the box in inches. */
export interface SupplierBox {
  readonly ref: string;
  readonly lb: number;
  /** Length, width, height in inches. */
  readonly inches?: readonly [number, number, number];
}

/**
 * Gross weight per case (with the carton, in pounds) and case size (inches) from the supplier's
 * list Rafa sent on 9 Dec 2026, matched to the catalog by Ref. Only the rows matched for sure;
 * the doubtful ones wait for Rafa. The list is the reference for the case, even where
 * size × pack differs.
 */
export const SUPPLIER_BOX_WEIGHTS_LB: readonly SupplierBox[] = [
  { ref: '01', lb: 4.85 },
  { ref: '02', lb: 13, inches: [19.5, 13, 8.5] },
  { ref: '03', lb: 13.2, inches: [19.5, 13, 8.5] },
  { ref: '04', lb: 8.55, inches: [19.5, 13, 8.5] },
  { ref: '05', lb: 7.45, inches: [19.5, 13, 8.5] },
  { ref: '06', lb: 7.7, inches: [19.5, 13, 8.5] },
  { ref: '07', lb: 22.7, inches: [18, 12, 3.5] },
  { ref: '09', lb: 20.7, inches: [18, 12, 4] },
  { ref: '10', lb: 31.5, inches: [15.5, 11.5, 10] },
  { ref: '11', lb: 11.9, inches: [18, 8, 7] },
  { ref: '12', lb: 21.8, inches: [14.5, 10, 6] },
  { ref: '15', lb: 12.55, inches: [16, 13, 7] },
  { ref: '16', lb: 14.75, inches: [11, 8.5, 8] },
  { ref: '18', lb: 6.6, inches: [10, 7, 9.5] },
  { ref: '19', lb: 11.65, inches: [13.5, 9.5, 12.5] },
  { ref: '22', lb: 26.85, inches: [13, 9.5, 9] },
  { ref: '23', lb: 10.55, inches: [11, 10, 4.5] },
  { ref: '24', lb: 16.95, inches: [16, 10, 19.5] },
  { ref: '25', lb: 18.7, inches: [17.5, 9, 16.5] },
  { ref: '26', lb: 14.55, inches: [16.5, 15, 6] },
  { ref: '27', lb: 5.05, inches: [11.5, 11.5, 7] },
  { ref: '28', lb: 7.92, inches: [12, 7.5, 10.5] },
  { ref: '29', lb: 9.45, inches: [13.5, 9, 7] },
  { ref: '30', lb: 9.45, inches: [13.5, 9, 7] },
  { ref: '31', lb: 9.45, inches: [13.5, 9, 7] },
  { ref: '32', lb: 9.45, inches: [13.5, 9, 7] },
  { ref: '33', lb: 8.15, inches: [10, 7.5, 8.5] },
  { ref: '34', lb: 8.15, inches: [10, 7.5, 8.5] },
  { ref: '35', lb: 8.15, inches: [10, 7.5, 8.5] },
  { ref: '36', lb: 8.15, inches: [10, 7.5, 8.5] },
  { ref: '37', lb: 7.7, inches: [10.5, 9, 8] },
  { ref: '38', lb: 7.7, inches: [10.5, 9, 8] },
  { ref: '39', lb: 7.7, inches: [10.5, 9, 8] },
  { ref: '40', lb: 7.7, inches: [10.5, 9, 8] },
  { ref: '41', lb: 7.7, inches: [10.5, 9, 8] },
  { ref: '42', lb: 12.3, inches: [17.5, 13, 11] },
  { ref: '43', lb: 12.3, inches: [17.5, 13, 11] },
  { ref: '44', lb: 12.3, inches: [17.5, 13, 11] },
  { ref: '45', lb: 32.8, inches: [16.5, 12, 9.5] },
  { ref: '46', lb: 17.4, inches: [15.5, 9.5, 11] },
  { ref: '48', lb: 23.54, inches: [14.5, 10, 8.5] },
  { ref: '51', lb: 9.45, inches: [12.5, 12.5, 4] },
  { ref: '52', lb: 9, inches: [12.25, 12, 4] },
  { ref: '54', lb: 21.5, inches: [10, 10, 17] },
  { ref: '55', lb: 16.05, inches: [28, 19.5, 7] },
  { ref: '56', lb: 12.3, inches: [12, 9.5, 5] },
  { ref: '57', lb: 12.55, inches: [12, 9.5, 5] },
  { ref: '58', lb: 10.5, inches: [22, 8, 12.5] },
  { ref: '59', lb: 8.55, inches: [15, 13.5, 6] },
  { ref: '63', lb: 5.95, inches: [11, 7, 7.5] },
  { ref: '64', lb: 14.1, inches: [11.5, 10.5, 6.5] },
  { ref: '65', lb: 20.25, inches: [16, 9.5, 2.5] },
  { ref: '67', lb: 12.1, inches: [16, 7.5, 7.75] },
  { ref: '69', lb: 22.9, inches: [11, 11.25, 7.5] },
  { ref: '78', lb: 14.95 },
  { ref: '85', lb: 22.9, inches: [16, 12.5, 8] },
  { ref: '86', lb: 18.5, inches: [18, 10, 10] },
  { ref: '100', lb: 25.1 },
];

export interface SupplierWeight {
  readonly product: Product;
  /** Gross weight per case on the list, in pounds. */
  readonly lb: number;
  /** Gross weight the product has today, in pounds, or null when it has none. */
  readonly currentLb: number | null;
  /** False when the weight already matches and only the case size changes. */
  readonly weightChanges: boolean;
  /** Case size on the list in inches, when it changes; null when the size stays as it is. */
  readonly inches: readonly [number, number, number] | null;
  /** Case size the product has today, in its own unit, or null when it has none. */
  readonly currentSize: string | null;
}

/** "07" and "7" are the same reference. */
function refKey(ref: string): string {
  const r = ref.trim().toLowerCase();
  return /^\d+$/.test(r) ? String(Number(r)) : r;
}

function sides(p: Product): [number, number, number] | null {
  const s: [number, number, number] = [p.boxLength, p.boxWidth, p.boxHeight];
  return s.every((x) => x > 0) ? s : null;
}

/**
 * Products of the list whose gross weight or case size is missing or differs from the list,
 * with what they have today so the change can be checked before it is written. Products that
 * already match (0.01 lb, 0.01 in, in whatever unit they were typed) are left out, and a part
 * that matches is not rewritten.
 */
export function pendingSupplierWeights(products: readonly Product[]): SupplierWeight[] {
  const byRef = new Map(SUPPLIER_BOX_WEIGHTS_LB.map((w) => [refKey(w.ref), w]));
  const out: SupplierWeight[] = [];
  for (const product of products) {
    const row = byRef.get(refKey(product.ref));
    if (!row || row.lb <= 0 || row.lb >= MAX_BOX_WEIGHT) continue;
    const currentLb = product.boxWeight
      ? convertWeight(product.boxWeight, product.boxWeightUnit).lb
      : null;
    const weightChanges = currentLb === null || Math.abs(currentLb - row.lb) >= 0.005;
    const now = sides(product);
    const toInches = CM_PER_UNIT[product.boxDimUnit] / CM_PER_UNIT.in;
    const sizeChanges =
      !!row.inches &&
      (!now || now.some((side, i) => Math.abs(side * toInches - row.inches![i]) >= 0.005));
    if (!weightChanges && !sizeChanges) continue;
    out.push({
      product,
      lb: row.lb,
      currentLb,
      weightChanges,
      inches: sizeChanges ? row.inches! : null,
      currentSize: now ? `${now.join(' × ')} ${product.boxDimUnit}` : null,
    });
  }
  return out;
}

import { convertWeight } from '../estimates/weight';
import { type Product, MAX_BOX_WEIGHT } from './product';

/**
 * Gross weight per case (with the carton, in pounds) from the supplier's list Rafa sent on
 * 9 Dec 2026, matched to the catalog by Ref. Only the rows matched for sure; the doubtful ones
 * wait for Rafa. The list is the reference for the gross weight, even where size × pack differs.
 */
export const SUPPLIER_BOX_WEIGHTS_LB: readonly { readonly ref: string; readonly lb: number }[] = [
  { ref: '01', lb: 4.85 },
  { ref: '02', lb: 13 },
  { ref: '03', lb: 13.2 },
  { ref: '04', lb: 8.55 },
  { ref: '05', lb: 7.45 },
  { ref: '06', lb: 7.7 },
  { ref: '07', lb: 22.7 },
  { ref: '09', lb: 20.7 },
  { ref: '10', lb: 31.5 },
  { ref: '11', lb: 11.9 },
  { ref: '12', lb: 21.8 },
  { ref: '15', lb: 12.55 },
  { ref: '16', lb: 14.75 },
  { ref: '18', lb: 6.6 },
  { ref: '19', lb: 11.65 },
  { ref: '22', lb: 26.85 },
  { ref: '23', lb: 10.55 },
  { ref: '24', lb: 16.95 },
  { ref: '25', lb: 18.7 },
  { ref: '26', lb: 14.55 },
  { ref: '27', lb: 5.05 },
  { ref: '28', lb: 7.92 },
  { ref: '29', lb: 9.45 },
  { ref: '30', lb: 9.45 },
  { ref: '31', lb: 9.45 },
  { ref: '32', lb: 9.45 },
  { ref: '33', lb: 8.15 },
  { ref: '34', lb: 8.15 },
  { ref: '35', lb: 8.15 },
  { ref: '36', lb: 8.15 },
  { ref: '37', lb: 7.7 },
  { ref: '38', lb: 7.7 },
  { ref: '39', lb: 7.7 },
  { ref: '40', lb: 7.7 },
  { ref: '41', lb: 7.7 },
  { ref: '42', lb: 12.3 },
  { ref: '43', lb: 12.3 },
  { ref: '44', lb: 12.3 },
  { ref: '45', lb: 32.8 },
  { ref: '46', lb: 17.4 },
  { ref: '48', lb: 23.54 },
  { ref: '51', lb: 9.45 },
  { ref: '52', lb: 9 },
  { ref: '54', lb: 21.5 },
  { ref: '55', lb: 16.05 },
  { ref: '56', lb: 12.3 },
  { ref: '57', lb: 12.55 },
  { ref: '58', lb: 10.5 },
  { ref: '59', lb: 8.55 },
  { ref: '63', lb: 5.95 },
  { ref: '64', lb: 14.1 },
  { ref: '65', lb: 20.25 },
  { ref: '67', lb: 12.1 },
  { ref: '69', lb: 22.9 },
  { ref: '78', lb: 14.95 },
  { ref: '85', lb: 22.9 },
  { ref: '86', lb: 18.5 },
  { ref: '100', lb: 25.1 },
];

/** Why a row of the list was not loaded. */
export type UnmatchedReason = 'whichProduct' | 'pack' | 'pallet' | 'notInCatalog' | 'refNotFound';

export interface UnmatchedRow {
  /** As written on the list, or the Ref. when it is not in the app. */
  readonly name: string;
  readonly lb: number;
  readonly reason: UnmatchedReason;
}

/** Rows of the list that did not match one product for sure: Rafa sorts them out by hand. */
export const SUPPLIER_UNMATCHED: readonly UnmatchedRow[] = [
  { name: 'SAZON COMPLETO', lb: 16.05, reason: 'whichProduct' },
  { name: 'NEZKA WAFERS 40/100G', lb: 7.9, reason: 'pack' },
  { name: 'MARGARINA VIGOR', lb: 14.75, reason: 'whichProduct' },
  { name: 'MILK SHORT CAKE 27G/6U/26PKT', lb: 14.1, reason: 'pack' },
  { name: 'SNACK CRAKERS BRAZIL', lb: 7.7, reason: 'whichProduct' },
  { name: 'COCONUT WATER', lb: 27.55, reason: 'whichProduct' },
  { name: 'PALLET DE JUGO', lb: 2927.6, reason: 'pallet' },
  { name: 'SALTINE 12/454G', lb: 15.85, reason: 'notInCatalog' },
  { name: 'CENTO TOMATO PASTE', lb: 20.7, reason: 'notInCatalog' },
  { name: 'NATA DE COCO FLAVORED', lb: 26.65, reason: 'notInCatalog' },
];

/** The rows to sort out by hand: the fixed ones and the Refs of the list missing in the app. */
export function unmatchedSupplierRows(products: readonly Product[]): UnmatchedRow[] {
  const refs = new Set(products.map((p) => refKey(p.ref)));
  const missing = SUPPLIER_BOX_WEIGHTS_LB.filter((w) => !refs.has(refKey(w.ref))).map(
    (w): UnmatchedRow => ({ name: `Ref. ${w.ref}`, lb: w.lb, reason: 'refNotFound' }),
  );
  return [...missing, ...SUPPLIER_UNMATCHED];
}

export interface SupplierWeight {
  readonly product: Product;
  /** Gross weight per case on the list, in pounds. */
  readonly lb: number;
  /** Gross weight the product has today, in pounds, or null when it has none. */
  readonly currentLb: number | null;
}

/** "07" and "7" are the same reference. */
function refKey(ref: string): string {
  const r = ref.trim().toLowerCase();
  return /^\d+$/.test(r) ? String(Number(r)) : r;
}

/**
 * Products of the list whose gross weight per case is missing or differs from the list, with
 * what they have today so the change can be checked before it is written. Products whose
 * weight already matches (to 0.01 lb, in whatever unit it was typed) are left out.
 */
export function pendingSupplierWeights(products: readonly Product[]): SupplierWeight[] {
  const byRef = new Map(SUPPLIER_BOX_WEIGHTS_LB.map((w) => [refKey(w.ref), w.lb]));
  const out: SupplierWeight[] = [];
  for (const product of products) {
    const lb = byRef.get(refKey(product.ref));
    if (!lb || lb <= 0 || lb >= MAX_BOX_WEIGHT) continue;
    const currentLb = product.boxWeight
      ? convertWeight(product.boxWeight, product.boxWeightUnit).lb
      : null;
    if (currentLb !== null && Math.abs(currentLb - lb) < 0.005) continue;
    out.push({ product, lb, currentLb });
  }
  return out;
}

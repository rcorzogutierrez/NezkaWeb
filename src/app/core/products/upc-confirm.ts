import {
  type Product,
  compareRefs,
  normalizeUpc,
  upcPendingInNotes,
  withoutUpcPending,
} from './product';

/** A product whose notes still say "UPC por confirmar" although it has a UPC. */
export interface PendingUpc {
  readonly product: Product;
  /** The notes once the reminder is gone. */
  readonly notes: string;
  /** The UPC is not 8, 12, 13 or 14 digits, or its check digit does not add up. */
  readonly suspicious: boolean;
}

/**
 * Whether a UPC/EAN (8, 12, 13 or 14 digits) has the right last digit. The last digit is a
 * check digit worked out from the others, so a digit typed wrong or left out shows up here.
 */
export function validUpc(upc: string): boolean {
  const digits = normalizeUpc(upc);
  if (!/^\d+$/.test(digits) || ![8, 12, 13, 14].includes(digits.length)) return false;
  const body = digits.slice(0, -1);
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    // From the right: 3, 1, 3, 1…
    sum += Number(body[body.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10 === Number(digits.at(-1));
}

/** The products to confirm in one go, by Ref. */
export function pendingUpcConfirmations(products: readonly Product[]): PendingUpc[] {
  return products
    .filter((p) => p.upc.trim() && upcPendingInNotes(p.notes))
    .sort(compareRefs)
    .map((product) => ({
      product,
      notes: withoutUpcPending(product.notes),
      suspicious: !validUpc(product.upc),
    }));
}

import { type Product, missingInfo } from '../products/product';

/** Active products lacking a UPC, photo, price… (see `missingInfo`). */
export function countMissing(products: readonly Product[]): number {
  return products.filter((p) => p.active && missingInfo(p).length > 0).length;
}

export type DayPart = 'morning' | 'afternoon' | 'evening';

/** Morning until noon, afternoon until 7 PM, evening after. */
export function dayPart(hour: number): DayPart {
  if (hour < 12) return 'morning';
  return hour < 19 ? 'afternoon' : 'evening';
}

/** "Rafael" from "Rafael Corzo", or the part of the email before the @. */
export function firstName(name: string, email: string): string {
  return name.trim().split(/\s+/)[0] || email.split('@')[0] || '';
}

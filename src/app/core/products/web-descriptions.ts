import type { Product } from './product';
import { refKey } from './category';

export type WebDescriptionTexts = Readonly<
  Record<string, { readonly es: string; readonly en: string }>
>;

export interface PendingWebDescription {
  readonly product: Product;
  readonly es: string;
  readonly en: string;
}

/**
 * Products with a written web description (by Ref.) whose own Spanish and English descriptions
 * are both still empty. A product with either one typed in is left alone.
 */
export function pendingWebDescriptions(
  products: readonly Product[],
  texts: WebDescriptionTexts,
): PendingWebDescription[] {
  const byRef = new Map(Object.entries(texts).map(([ref, t]) => [refKey(ref), t] as const));
  const out: PendingWebDescription[] = [];
  for (const product of products) {
    if (product.webDescriptionEs.trim() || product.webDescriptionEn.trim()) continue;
    const t = product.ref.trim() ? byRef.get(refKey(product.ref)) : undefined;
    if (t) out.push({ product, es: t.es, en: t.en });
  }
  return out;
}

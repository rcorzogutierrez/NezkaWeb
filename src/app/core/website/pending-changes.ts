import type { Product } from '../products/product';
import { type Showcase, type ShowcaseItem, planShowcase, samePageFields } from './showcase';

/** One published field that is different now. Only fields the website shows are compared. */
export type FieldChange =
  | {
      readonly field: 'ref' | 'description' | 'size' | 'pack' | 'pallet';
      before: string;
      after: string;
    }
  | { readonly field: 'price'; before: number | null; after: number | null }
  /** `before` / `after` say whether there is a photo; both true means it was replaced. */
  | { readonly field: 'photo'; before: boolean; after: boolean }
  /** Something only the product's page shows (texts, ingredients, allergens, extra photos). */
  | { readonly field: 'page' };

/** Why a published product would leave the website. */
export type RemovedReason = 'inactive' | 'incomplete' | 'gone';

export type PendingChange =
  | { readonly kind: 'added'; readonly ref: string; readonly description: string }
  | {
      readonly kind: 'removed';
      readonly ref: string;
      readonly description: string;
      readonly reason: RemovedReason;
    }
  | {
      readonly kind: 'changed';
      readonly ref: string;
      readonly description: string;
      readonly fields: readonly FieldChange[];
    };

export interface PendingChanges {
  readonly changes: readonly PendingChange[];
  /** Prices would go on (`shown`) or come off (`hidden`) the website. */
  readonly prices: 'shown' | 'hidden' | null;
}

const key = (ref: string) => ref.trim().toLowerCase();
const fold = (text: string) => text.trim().toLowerCase();

function fieldChanges(
  before: ShowcaseItem,
  after: ShowcaseItem,
  comparePrice: boolean,
): FieldChange[] {
  const fields: FieldChange[] = [];
  if (before.ref !== after.ref) fields.push({ field: 'ref', before: before.ref, after: after.ref });
  for (const field of ['description', 'size', 'pack', 'pallet'] as const) {
    if (before[field] !== after[field]) {
      fields.push({ field, before: before[field], after: after[field] });
    }
  }
  if (comparePrice && (before.price ?? null) !== (after.price ?? null)) {
    fields.push({ field: 'price', before: before.price ?? null, after: after.price ?? null });
  }
  if (before.photoUrl !== after.photoUrl) {
    fields.push({ field: 'photo', before: !!before.photoUrl, after: !!after.photoUrl });
  }
  if (!samePageFields(before, after)) fields.push({ field: 'page' });
  return fields;
}

/**
 * What publishing now would change on the website: the products as they are, compared with
 * the last publication (`public/nezka`), never with single edits, so an edit that is undone
 * drops off the list. Products are matched by Ref.; a Ref. that changed on a product with the
 * same description is shown as one change instead of a removal plus an addition.
 */
export function pendingChanges(
  published: Showcase,
  products: readonly Product[],
  showPrices: boolean,
): PendingChanges {
  const next = planShowcase(products, showPrices).items;
  // When prices go on or off as a whole, that one line says it; no price change per product.
  const comparePrice = published.showPrices === showPrices;
  const before = new Map(published.items.map((i) => [key(i.ref), i]));
  const nextKeys = new Set(next.map((i) => key(i.ref)));

  const added: ShowcaseItem[] = [];
  const changes: PendingChange[] = [];
  for (const item of next) {
    const old = before.get(key(item.ref));
    if (!old) {
      added.push(item);
      continue;
    }
    const fields = fieldChanges(old, item, comparePrice);
    if (fields.length) {
      changes.push({ kind: 'changed', ref: item.ref, description: item.description, fields });
    }
  }

  const removed = published.items.filter((i) => !nextKeys.has(key(i.ref)));
  const removedChanges: PendingChange[] = [];
  for (const old of removed) {
    const product = products.find((p) => key(p.ref) === key(old.ref));
    const reason: RemovedReason = !product ? 'gone' : product.active ? 'incomplete' : 'inactive';
    if (reason === 'gone') {
      // Same description, new Ref.: the Ref. was edited, not a product swapped for another.
      const matches = added.filter((i) => fold(i.description) === fold(old.description));
      if (matches.length === 1) {
        const item = matches[0];
        added.splice(added.indexOf(item), 1);
        changes.push({
          kind: 'changed',
          ref: item.ref,
          description: item.description,
          fields: fieldChanges(old, item, comparePrice),
        });
        continue;
      }
    }
    removedChanges.push({ kind: 'removed', ref: old.ref, description: old.description, reason });
  }

  return {
    changes: [
      ...added.map((i): PendingChange => ({
        kind: 'added',
        ref: i.ref,
        description: i.description,
      })),
      ...changes,
      ...removedChanges,
    ],
    prices: comparePrice ? null : showPrices ? 'shown' : 'hidden',
  };
}

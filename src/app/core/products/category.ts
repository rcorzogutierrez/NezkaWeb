import { fold } from '../clients/client';
import type { Product } from './product';

/** Longest category name; `firestore.rules` checks the same limit. */
export const CATEGORY_MAX_LENGTH = 40;

/** `?category=none` lists the products without one. */
export const NO_CATEGORY = 'none';

/**
 * The categories Rafa approved on 10 Dec 2026, with the English name the catalog PDF prints.
 * Products keep the name as text, so a category typed in the form is just as good.
 */
export const DEFAULT_CATEGORIES: readonly { readonly name: string; readonly en: string }[] = [
  { name: 'Bebidas', en: 'Beverages' },
  { name: 'Cereales', en: 'Cereal' },
  { name: 'Desechables y empaques', en: 'Disposables & Packaging' },
  { name: 'Despensa', en: 'Pantry' },
  { name: 'Dulces y postres', en: 'Candy & Desserts' },
  { name: 'Galletas', en: 'Cookies & Crackers' },
  { name: 'Lácteos', en: 'Dairy' },
  { name: 'Snacks y chips', en: 'Snacks & Chips' },
];

/** Suggested category of Refs 01 to 103, as approved by Rafa on 10 Dec 2026. */
const SUGGESTED: readonly (readonly [string, readonly string[]])[] = [
  [
    'Galletas',
    [
      '18',
      '19',
      '20',
      '21',
      '26',
      '27',
      '28',
      '29',
      '30',
      '31',
      '32',
      '33',
      '34',
      '35',
      '36',
      '37',
      '38',
      '39',
      '40',
      '41',
      '42',
      '43',
      '44',
      '47',
      '58',
      '59',
      '60',
      '61',
      '62',
      '63',
      '94',
      '95',
      '96',
      '97',
    ],
  ],
  [
    'Despensa',
    [
      '14',
      '15',
      '16',
      '17',
      '22',
      '23',
      '56',
      '57',
      '64',
      '65',
      '66',
      '67',
      '68',
      '69',
      '83',
      '90',
      '99',
      '100',
      '101',
      '103',
    ],
  ],
  [
    'Bebidas',
    ['11', '12', '13', '48', '70', '71', '72', '73', '74', '75', '76', '77', '78', '92', '93'],
  ],
  ['Desechables y empaques', ['49', '50', '51', '52', '53', '54', '55', '87', '88', '89']],
  ['Dulces y postres', ['24', '25', '45', '46', '84', '85', '86']],
  ['Snacks y chips', ['01', '02', '03', '04', '05', '06']],
  ['Lácteos', ['07', '08', '09', '10', '91', '98']],
  ['Cereales', ['79', '80', '81', '82', '102']],
];

/** "07" and "7" are the same reference. */
export function refKey(ref: string): string {
  const r = ref.trim().toLowerCase();
  return /^\d+$/.test(r) ? String(Number(r)) : r;
}

const SUGGESTED_BY_REF = new Map(
  SUGGESTED.flatMap(([category, refs]) => refs.map((ref) => [refKey(ref), category] as const)),
);

/** Spaces trimmed and collapsed: what gets stored. */
export function cleanCategory(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/**
 * Every category to choose from: the approved ones and any other a product uses, in
 * alphabetical order. The same name typed with other capitals or accents counts once.
 */
export function categoryNames(products: readonly Pick<Product, 'category'>[]): string[] {
  const byKey = new Map<string, string>();
  for (const { name } of DEFAULT_CATEGORIES) byKey.set(fold(name), name);
  for (const p of products) {
    const name = cleanCategory(p.category);
    if (name && !byKey.has(fold(name))) byKey.set(fold(name), name);
  }
  return [...byKey.values()].sort((a, b) => fold(a).localeCompare(fold(b)));
}

/** The name as already spelled in the list ("galletas" becomes "Galletas"), or as typed. */
export function canonicalCategory(name: string, names: readonly string[]): string {
  const clean = cleanCategory(name);
  return names.find((n) => fold(n) === fold(clean)) ?? clean;
}

/** True when the product belongs to the filter: '' is every product, `none` those without one. */
export function matchesCategory(p: Pick<Product, 'category'>, filter: string): boolean {
  if (!filter) return true;
  if (filter === NO_CATEGORY) return !p.category.trim();
  return fold(p.category) === fold(filter);
}

/** How many products each category has, by folded name, plus `none`. */
export function categoryCounts(
  products: readonly Pick<Product, 'category'>[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const p of products) {
    const key = p.category.trim() ? fold(p.category) : NO_CATEGORY;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/** The name the catalog PDF prints: English for the approved ones, else as typed. */
export function categoryPdfName(name: string): string {
  const clean = cleanCategory(name);
  if (!clean) return 'Other';
  return DEFAULT_CATEGORIES.find((c) => fold(c.name) === fold(clean))?.en ?? clean;
}

export interface SuggestedCategory {
  readonly product: Product;
  readonly category: string;
}

/** Products of Refs 01 to 103 still without a category, with the one suggested for them. */
export function pendingCategories(products: readonly Product[]): SuggestedCategory[] {
  const out: SuggestedCategory[] = [];
  for (const product of products) {
    if (product.category.trim()) continue;
    const category = SUGGESTED_BY_REF.get(refKey(product.ref));
    if (category) out.push({ product, category });
  }
  return out;
}

/**
 * Products grouped by category for the PDFs: groups in alphabetical order of the printed name
 * (`name`, English by default), those without a category last, and each group in the order given.
 */
export function groupByCategory<T extends Pick<Product, 'category'>>(
  products: readonly T[],
  name: (category: string) => string = categoryPdfName,
): { readonly title: string; readonly items: T[] }[] {
  const groups = new Map<string, { title: string; items: T[] }>();
  for (const p of products) {
    const key = p.category.trim() ? fold(p.category) : '';
    let group = groups.get(key);
    if (!group) {
      group = { title: name(p.category), items: [] };
      groups.set(key, group);
    }
    group.items.push(p);
  }
  const other = groups.get('');
  groups.delete('');
  const sorted = [...groups.values()].sort((a, b) => fold(a.title).localeCompare(fold(b.title)));
  return other ? [...sorted, other] : sorted;
}

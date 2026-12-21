import { DEFAULT_PAGE_SIZE } from '../../shared/ui/paginator';
import { matchesCategory } from './category';
import {
  MISSING_INFO,
  type MissingInfo,
  type Product,
  matchesProductSearch,
  missingInfo,
} from './product';

export type StatusFilter = 'all' | 'active' | 'inactive';
export const STATUS_FILTERS: readonly StatusFilter[] = ['all', 'active', 'inactive'];
/**
 * `any` lists products missing something; a MissingInfo lists those missing that one item.
 * `cost` lists those without a private cost: only administrators get the option, and it filters
 * nothing when the costs are not loaded.
 */
export type MissingFilter = '' | 'any' | 'cost' | MissingInfo;

/** The search and filters of the product list, as kept in its URL. */
export interface ProductListFilter {
  readonly q: string;
  readonly status: StatusFilter;
  readonly missing: MissingFilter;
  /** '' is every category, `none` the products without one, else a category name. */
  readonly category: string;
}

/** The URL's query values, cleaned up: anything unknown means "no filter". */
export function readStatus(value: string | undefined): StatusFilter {
  return STATUS_FILTERS.includes(value as StatusFilter) ? (value as StatusFilter) : 'all';
}

export function readMissing(value: string | undefined): MissingFilter {
  const m = value ?? '';
  return m === 'any' || m === 'cost' || MISSING_INFO.includes(m as MissingInfo)
    ? (m as MissingFilter)
    : '';
}

export function readListFilter(params: {
  q?: string;
  status?: string;
  missing?: string;
  category?: string;
}): ProductListFilter {
  return {
    q: params.q ?? '',
    status: readStatus(params.status),
    missing: readMissing(params.missing),
    category: params.category?.trim() ?? '',
  };
}

export interface ListedProduct {
  readonly product: Product;
  readonly missing: readonly MissingInfo[];
}

/**
 * The products the list shows for these filters, in the list's order (by reference). `costs` are
 * the private costs by product id, when loaded (administrators only).
 */
export function filterProducts(
  products: readonly Product[],
  { q, status, missing, category }: ProductListFilter,
  costs?: ReadonlyMap<string, number>,
): ListedProduct[] {
  return products
    .map((p) => ({ product: p, missing: missingInfo(p) }))
    .filter(
      ({ product, missing: lacks }) =>
        (status === 'all' || product.active === (status === 'active')) &&
        matchesMissing(missing, lacks, costs && !costs.get(product.id)) &&
        matchesCategory(product, category) &&
        matchesProductSearch(product, q),
    );
}

function matchesMissing(
  missing: MissingFilter,
  lacks: readonly MissingInfo[],
  /** True when the product has no cost; undefined when the costs are not loaded. */
  noCost: boolean | undefined,
): boolean {
  if (missing === '') return true;
  if (missing === 'any') return lacks.length > 0;
  if (missing === 'cost') return noCost ?? true;
  return lacks.includes(missing);
}

/** Query params that bring the list back with these filters (and page / page size). */
export function listQueryParams(
  filter: ProductListFilter,
  page = 1,
  size: number = DEFAULT_PAGE_SIZE,
): Record<string, string | number | null> {
  const q = filter.q.trim();
  return {
    q: q || null,
    status: filter.status === 'all' ? null : filter.status,
    missing: filter.missing || null,
    category: filter.category || null,
    page: page > 1 ? page : null,
    size: size === DEFAULT_PAGE_SIZE ? null : size,
  };
}

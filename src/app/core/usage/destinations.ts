/**
 * The screens and actions the home page can offer as shortcuts, in the order used before
 * there is any history. A visit to a page under a path (a product, the inventory count…)
 * counts for the closest one.
 */
export const DESTINATIONS = [
  { key: 'produce', path: '/produce' },
  { key: 'priceList', path: '/price-list' },
  { key: 'inventory', path: '/inventory' },
  { key: 'catalog', path: '/catalog' },
  { key: 'products', path: '/products' },
  { key: 'clients', path: '/clients' },
  { key: 'importSales', path: '/inventory/import' },
  { key: 'newProduct', path: '/products/new', action: true },
  { key: 'usda', path: '/usda-market' },
  { key: 'receive', path: '/inventory/receive' },
  { key: 'priceHistory', path: '/price-history' },
  { key: 'newClient', path: '/clients/new', action: true },
  { key: 'invoices', path: '/invoices' },
  { key: 'website', path: '/website', admin: true },
  { key: 'users', path: '/users', admin: true },
] as const satisfies readonly {
  key: string;
  path: string;
  /** Creates something: counted, but not listed as a place to go back to. */
  action?: boolean;
  /** Only for administrators. */
  admin?: boolean;
}[];

export type Destination = (typeof DESTINATIONS)[number];
export type DestinationKey = Destination['key'];

/** The destination a path belongs to, the longest that matches. */
export function destinationOf(path: string): Destination | null {
  let best: Destination | null = null;
  for (const d of DESTINATIONS) {
    if (
      (path === d.path || path.startsWith(`${d.path}/`)) &&
      d.path.length > (best?.path.length ?? 0)
    ) {
      best = d;
    }
  }
  return best;
}

/** Records the home page lists by name once their page has said it. */
export const RECORD_KINDS = ['products', 'clients', 'produce'] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

const NOT_RECORDS = new Set(['new', 'import']);

/** `products` for `/products/abc`, null for lists, forms to create and other pages. */
export function recordKindOf(path: string): RecordKind | null {
  const [, kind, id, extra] = path.split('/');
  if (!id || extra !== undefined || NOT_RECORDS.has(id)) return null;
  return (RECORD_KINDS as readonly string[]).includes(kind ?? '') ? (kind as RecordKind) : null;
}

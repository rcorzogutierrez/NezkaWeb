import {
  createPhysicalCountServiceMock,
  providePhysicalCountServiceMock,
  testCount,
} from '../testing/physical-count-service.mock';
import { todayIso } from './core/estimates/estimate';
import { type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { vi } from 'vitest';
import {
  createAuthServiceMock,
  provideAuthServiceMock,
  testUser,
} from '../testing/auth-service.mock';
import { axeViolations } from '../testing/axe';
import {
  createInventoryServiceMock,
  provideInventoryServiceMock,
  testMove,
  testStock,
} from '../testing/inventory-service.mock';
import {
  createInvoicesServiceMock,
  provideInvoicesServiceMock,
  testInvoice,
} from '../testing/invoices-service.mock';
import {
  createProduceServiceMock,
  provideProduceServiceMock,
  testPriceChange,
  testProduce,
} from '../testing/produce-service.mock';
import {
  createProductCostsServiceMock,
  provideProductCostsServiceMock,
} from '../testing/product-costs-service.mock';
import {
  createProductsServiceMock,
  provideProductsServiceMock,
  testProduct,
} from '../testing/products-service.mock';
import { useLanguage } from '../testing/setup';
import { createUsersServiceMock, provideUsersServiceMock } from '../testing/users-service.mock';
import { PdfService } from './core/pdf/pdf.service';
import { toMarket } from './core/usda/usda';
import { UsdaService } from './core/usda/usda.service';
import { CatalogPage } from './features/catalog/catalog-page';
import { CountPage } from './features/inventory/count-page';
import { CountReviewPage } from './features/inventory/count-review-page';
import { CountsPage } from './features/inventory/counts-page';
import { InventoryPage } from './features/inventory/inventory-page';
import { MovesPage } from './features/inventory/moves-page';
import { InvoicesPage } from './features/invoices/invoices-page';
import { PriceHistoryPage } from './features/produce/price-history-page';
import { PriceListPage } from './features/produce/price-list-page';
import { ProducePage } from './features/produce/produce-page';
import { ProductsPage } from './features/products/products-page';
import { MarketPage } from './features/usda/market-page';
import { UsersPage } from './features/users/users-page';

/**
 * Every list screen, checked with axe in each state a person can meet: loading, with data,
 * a search that finds nothing, and empty. (Clients has the same check in its own spec.)
 */
describe('Accessibility (axe) of the lists', () => {
  const admin = testUser({ role: 'admin' });
  const leek = testProduce();
  const fig = testProduce({ id: 'fig', name: 'Fig', category: 'fruits', price: 20 });
  let products: ReturnType<typeof createProductsServiceMock>;
  let invoices: ReturnType<typeof createInvoicesServiceMock>;
  let users: ReturnType<typeof createUsersServiceMock>;
  let produce: ReturnType<typeof createProduceServiceMock>;
  let inventory: ReturnType<typeof createInventoryServiceMock>;
  let market: ReturnType<typeof vi.fn>;
  let physical: ReturnType<typeof createPhysicalCountServiceMock>;
  let harness: RouterTestingHarness;
  let page: HTMLElement;

  async function open(path: string, component: Type<unknown>, route?: string) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [{ path: route ?? path.split('?')[0].slice(1), component }],
          withComponentInputBinding(),
        ),
        provideAuthServiceMock(createAuthServiceMock(admin)),
        provideProductsServiceMock(products),
        provideProductCostsServiceMock(createProductCostsServiceMock()),
        provideInvoicesServiceMock(invoices),
        provideUsersServiceMock(users),
        provideProduceServiceMock(produce),
        provideInventoryServiceMock(inventory),
        providePhysicalCountServiceMock(physical),
        { provide: UsdaService, useValue: { market } },
        { provide: PdfService, useValue: { download: vi.fn(), open: vi.fn() } },
      ],
    });
    useLanguage('en');
    harness = await RouterTestingHarness.create(path);
    await settle();
    page = harness.routeNativeElement as HTMLElement;
  }

  async function settle() {
    for (let i = 0; i < 3; i++) {
      harness.detectChanges();
      await harness.fixture.whenStable();
    }
  }

  async function search(text: string) {
    const input = page.querySelector<HTMLInputElement>('input[type=search]')!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    await settle();
  }

  /** Runs axe and says which state failed, so a failure reads "no-match: label → #id". */
  async function check(state: string) {
    expect((await axeViolations(page)).map((v) => `${state}: ${v}`)).toEqual([]);
  }

  beforeEach(() => {
    products = createProductsServiceMock([
      testProduct(),
      testProduct({ id: 'guava', ref: '13', description: 'Guava Paste' }),
    ]);
    invoices = createInvoicesServiceMock([testInvoice()]);
    users = createUsersServiceMock([admin, testUser({ uid: 'beto', name: 'Beto', role: 'user' })]);
    produce = createProduceServiceMock(
      [leek, fig],
      [testPriceChange(), testPriceChange({ id: 'c2', after: 30 })],
    );
    inventory = createInventoryServiceMock(
      [testStock({ id: 'leek', qty: 4 }), testStock({ id: 'fig', qty: 0 })],
      [testMove()],
    );
    market = vi.fn(async () => toMarket([]));
    physical = createPhysicalCountServiceMock([testCount({ day: todayIso(), status: 'adjusted' })]);
  });

  it('Products', async () => {
    products.products.set(undefined);
    await open('/products', ProductsPage);
    expect(page.querySelector('app-list-skeleton')).not.toBeNull();
    await check('loading');
    products.products.set([testProduct()]);
    await settle();
    await check('loaded');
    await search('zzz');
    expect(page.querySelector('app-empty-state')).not.toBeNull();
    await check('no-match');
    products.products.set([]);
    await settle();
    await check('empty');
  });

  it('Invoices', async () => {
    invoices.invoices.set(undefined);
    await open('/invoices', InvoicesPage);
    expect(page.querySelector('app-list-skeleton')).not.toBeNull();
    await check('loading');
    invoices.invoices.set([testInvoice()]);
    await settle();
    await check('loaded');
    await search('zzz');
    expect(page.querySelector('app-empty-state')).not.toBeNull();
    await check('no-match');
    invoices.invoices.set([]);
    await settle();
    await check('empty');
  });

  it('Users', async () => {
    users.users.set(undefined);
    await open('/users', UsersPage);
    expect(page.querySelector('app-list-skeleton')).not.toBeNull();
    await check('loading');
    users.users.set([admin, testUser({ uid: 'beto', name: 'Beto', role: 'user' })]);
    await settle();
    await check('loaded');
  });

  it('Catalog', async () => {
    products.products.set(undefined);
    await open('/catalog', CatalogPage);
    expect(page.querySelector('app-list-skeleton')).not.toBeNull();
    await check('loading');
    products.products.set([testProduct()]);
    await settle();
    await check('loaded');
    await search('zzz');
    expect(page.querySelector('app-empty-state')).not.toBeNull();
    await check('no-match');
    products.products.set([]);
    await settle();
    await check('empty');
  });

  it('Produce prices', async () => {
    produce.items.set(undefined);
    await open('/produce', ProducePage);
    expect(page.querySelector('app-list-skeleton')).not.toBeNull();
    await check('loading');
    produce.items.set([leek, fig]);
    await settle();
    await check('loaded');
    await search('zzz');
    expect(page.querySelector('app-empty-state')).not.toBeNull();
    await check('no-match');
    produce.items.set([]);
    await settle();
    await check('empty');
  });

  it('Price list', async () => {
    produce.items.set(undefined);
    await open('/price-list', PriceListPage);
    expect(page.querySelector('app-list-skeleton')).not.toBeNull();
    await check('loading');
    produce.items.set([leek, fig]);
    await settle();
    await check('loaded');
    produce.items.set([testProduce({ price: null })]);
    await settle();
    expect(page.querySelector('app-empty-state')).not.toBeNull();
    await check('empty');
  });

  it('Inventory', async () => {
    inventory.stock.set(undefined);
    await open('/inventory', InventoryPage);
    expect(page.querySelector('app-list-skeleton')).not.toBeNull();
    await check('loading');
    inventory.stock.set(new Map([['leek', testStock({ id: 'leek', qty: 4 })]]));
    await settle();
    await check('loaded');
    await search('zzz');
    expect(page.querySelector('app-empty-state')).not.toBeNull();
    await check('no-match');
  });

  it('Physical counts', async () => {
    physical.counts.set([
      testCount({ day: todayIso(), status: 'open', counts: new Map([['leek', 3]]) }),
      testCount({ day: '2026-12-01', status: 'saved', closedByName: 'Rafa' }),
    ]);
    await open('/counts', CountsPage);
    expect(page.querySelector('table')).not.toBeNull();
    await check('loaded');
    physical.counts.set([]);
    await settle();
    expect(page.querySelector('app-empty-state')).not.toBeNull();
    expect(page.textContent).toContain('No physical count yet');
    await check('empty with alert');
  });

  it('Physical count, counting', async () => {
    physical.counts.set([testCount({ day: todayIso(), counts: new Map([['leek', 3]]) })]);
    await open('/count', CountPage);
    expect(page.querySelector('app-qty-stepper')).not.toBeNull();
    await check('counting');
  });

  it('Physical count, review', async () => {
    physical.counts.set([
      testCount({
        day: todayIso(),
        status: 'done',
        counts: new Map([
          ['leek', 3],
          ['fig', 1],
        ]),
      }),
    ]);
    const countedAt = { toDate: () => new Date(2026, 11, 1) } as never;
    inventory.stock.set(
      new Map([
        ['leek', testStock({ id: 'leek', qty: 4, countedAt })],
        ['fig', testStock({ id: 'fig', qty: 0, countedAt })],
      ]),
    );
    await open(`/counts/${todayIso()}`, CountReviewPage, 'counts/:day');
    expect(page.querySelector('table')).not.toBeNull();
    await check('review');
  });

  it('Inventory movements', async () => {
    await open('/moves', MovesPage);
    expect(page.querySelector('table')).not.toBeNull();
    await check('loaded');
  });

  it('Inventory movements, none', async () => {
    inventory = createInventoryServiceMock([], []);
    await open('/moves', MovesPage);
    expect(page.querySelector('app-empty-state')).not.toBeNull();
    await check('empty');
  });

  it('Price history', async () => {
    await open('/price-history', PriceHistoryPage);
    expect(page.querySelector('table')).not.toBeNull();
    await check('loaded');
  });

  it('Price history, none', async () => {
    produce = createProduceServiceMock([leek], []);
    await open('/price-history', PriceHistoryPage);
    expect(page.querySelector('app-empty-state')).not.toBeNull();
    await check('empty');
  });

  it('USDA market', async () => {
    await open('/usda-market', MarketPage);
    expect(page.querySelector('app-empty-state')).not.toBeNull();
    await check('empty');
  });
});

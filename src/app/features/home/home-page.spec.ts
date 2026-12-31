import {
  createPhysicalCountServiceMock,
  providePhysicalCountServiceMock,
  testCount,
} from '../../../testing/physical-count-service.mock';
import { todayIso } from '../../core/estimates/estimate';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import {
  createAuthServiceMock,
  provideAuthServiceMock,
  testUser,
} from '../../../testing/auth-service.mock';
import {
  createInventoryServiceMock,
  provideInventoryServiceMock,
  testStock,
} from '../../../testing/inventory-service.mock';
import {
  createProduceServiceMock,
  provideProduceServiceMock,
  testProduce,
} from '../../../testing/produce-service.mock';
import {
  createProductsServiceMock,
  provideProductsServiceMock,
  testProduct,
} from '../../../testing/products-service.mock';
import {
  createShowcaseServiceMock,
  provideShowcaseServiceMock,
} from '../../../testing/showcase-service.mock';
import { useLanguage } from '../../../testing/setup';
import type { Stock } from '../../core/inventory/inventory';
import type { Usage } from '../../core/usage/usage';
import type { UserProfile } from '../../core/users/user-profile';
import { HomePage } from './home-page';

describe('HomePage', () => {
  let page: HTMLElement;
  const now = Date.now();
  const MIN = 60_000;

  function saveUsage(user: UserProfile, usage: Usage) {
    localStorage.setItem(`nezka.usage.${user.uid}`, JSON.stringify(usage));
  }

  async function open(
    user: UserProfile,
    options: { language?: 'en' | 'es'; stock?: readonly Stock[]; complete?: boolean } = {},
  ) {
    const showcase = createShowcaseServiceMock({
      items: [{ ref: '99', description: 'Gone', size: '', pack: '', pallet: '', photoUrl: '' }],
      showPrices: false,
    });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '', component: HomePage }]),
        provideAuthServiceMock(createAuthServiceMock(user)),
        provideProductsServiceMock(
          createProductsServiceMock(options.complete ? [] : [testProduct()]),
        ),
        provideShowcaseServiceMock(showcase),
        provideProduceServiceMock(
          createProduceServiceMock([
            testProduce(),
            testProduce({ id: 'mango', name: 'Mango Tommy', unit: '9 ct', category: 'fruits' }),
          ]),
        ),
        provideInventoryServiceMock(createInventoryServiceMock(options.stock ?? [])),
        providePhysicalCountServiceMock(
          createPhysicalCountServiceMock([testCount({ day: todayIso(), status: 'adjusted' })]),
        ),
      ],
    });
    useLanguage(options.language ?? 'en');
    const harness = await RouterTestingHarness.create('/');
    await harness.fixture.whenStable();
    page = harness.routeNativeElement as HTMLElement;
    return showcase;
  }

  const cards = () =>
    [...page.querySelectorAll('[aria-labelledby="home-most-used"] a')].map((a) =>
      a.getAttribute('data-key'),
    );
  const others = () =>
    [...page.querySelectorAll('[aria-labelledby="home-other"] li:not(.sm\\:hidden) a')].map((a) =>
      a.textContent?.trim(),
    );

  beforeEach(() => localStorage.clear());

  it('greets by first name and starts with the default order', async () => {
    await open(testUser());
    expect(page.querySelector('h1')?.textContent).toMatch(/Good (morning|afternoon|evening), Ana/);
    expect(cards()).toEqual([
      'produce',
      'priceList',
      'inventory',
      'catalog',
      'products',
      'clients',
      'importSales',
      'newProduct',
    ]);
    expect(others()).toEqual([
      'USDA market',
      'Receive goods',
      'Price history',
      'New client',
      'Invoices',
    ]);
    expect(page.textContent).toContain('What you open last shows up here');
  });

  it('puts first what is used most', async () => {
    const user = testUser();
    saveUsage(user, {
      screens: {
        usda: { score: 9, at: now - MIN },
        clients: { score: 4, at: now - MIN },
        produce: { score: 1, at: now - 60 * 24 * 60 * MIN },
      },
      recent: [],
    });
    await open(user);
    // Used long ago still counts, but less than what is used now.
    expect(cards().slice(0, 4)).toEqual(['usda', 'clients', 'produce', 'priceList']);
    expect(others()).not.toContain('USDA market');
    expect(others()).toContain('Receive goods');
  });

  it('lists the records and screens opened last, by name', async () => {
    const user = testUser();
    saveUsage(user, {
      screens: {},
      recent: [
        { path: '/products/mango', at: now - 20 * MIN, title: 'Mango Pulp', detail: '12' },
        { path: '/clients/x', at: now - 30 * MIN },
        { path: '/price-list', at: now - 26 * 60 * MIN },
      ],
    });
    await open(user);
    const recent = page.querySelector('[aria-labelledby="home-recent"]')!;
    const links = [...recent.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/products/mango', '/price-list']);
    expect(links[0]!.textContent).toContain('Product · Ref. 12');
    expect(links[0]!.textContent).toContain('20 minutes ago');
    expect(links[1]!.textContent).toContain('Price list');
    expect(links[1]!.textContent).toContain('yesterday');
  });

  it('lists what to order and products with missing data', async () => {
    await open(testUser(), {
      stock: [
        testStock({ id: 'mango', qty: 0, min: 6 }),
        testStock({ id: 'leek', qty: 9, min: 4 }),
      ],
    });
    const attention = page.querySelector('[aria-labelledby="home-attention"]')!;
    expect(attention.textContent).toContain('1 Produce item to order');
    expect(attention.textContent).toContain('Mango Tommy: 0 left');
    expect(attention.textContent).toContain('1 product with missing data');
    const inventory = page.querySelector('[data-key="inventory"]')!;
    expect(inventory.textContent).toContain('1 product to order');
  });

  it('says all is caught up, in Spanish too', async () => {
    await open(testUser(), { language: 'es', complete: true });
    expect(page.textContent).toContain('Lo que más usas');
    expect(page.textContent).toContain('Todo al día');
    expect(page.textContent).not.toMatch(/vencida|por cobrar|facturado/i);
  });

  it('tells administrators about website changes not published', async () => {
    const showcase = await open(testUser({ role: 'admin' }));
    expect(showcase.watch).toHaveBeenCalled();
    expect(page.textContent).toContain('2 changes not published on the website');
  });

  it('does not read the website or offer admin screens to other users', async () => {
    const showcase = await open(testUser());
    expect(showcase.watch).not.toHaveBeenCalled();
    expect(page.textContent).not.toContain('not published');
    expect(page.textContent).not.toContain('Users');
  });
});

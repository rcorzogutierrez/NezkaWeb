import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import {
  createAuthServiceMock,
  provideAuthServiceMock,
  testUser,
} from '../../../testing/auth-service.mock';
import {
  createInvoicesServiceMock,
  provideInvoicesServiceMock,
  testInvoice,
} from '../../../testing/invoices-service.mock';
import {
  createProductsServiceMock,
  provideProductsServiceMock,
  testProduct,
} from '../../../testing/products-service.mock';
import {
  createShowcaseServiceMock,
  provideShowcaseServiceMock,
} from '../../../testing/showcase-service.mock';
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
import { useLanguage } from '../../../testing/setup';
import type { Stock } from '../../core/inventory/inventory';
import { todayIso } from '../../core/estimates/estimate';
import type { Invoice } from '../../core/invoices/invoice';
import type { UserProfile } from '../../core/users/user-profile';
import { HomePage } from './home-page';

describe('HomePage', () => {
  let page: HTMLElement;
  const now = new Date();
  const year = now.getFullYear();
  const today = todayIso(now);
  const daysAgo = (n: number) => todayIso(new Date(now.getTime() - n * 24 * 60 * 60 * 1000));

  /** One open invoice from today, one paid, and one open that fell due 4 days ago. */
  const someInvoices = [
    testInvoice({
      id: '121291',
      number: '121291',
      date: today,
      dueDate: '9999-12-31',
      total: 4420,
    }),
    testInvoice({
      id: '121290',
      number: '121290',
      clientId: 'cafe',
      clientName: 'Café Habana',
      date: today,
      status: 'paid',
      total: 720,
    }),
    testInvoice({
      id: '121286',
      number: '121286',
      clientId: 'sedano',
      clientName: "Sedano's",
      date: daysAgo(19),
      dueDate: daysAgo(4),
      total: 7320,
    }),
  ];

  async function open(
    user: UserProfile,
    language: 'en' | 'es' = 'en',
    invoices: readonly Invoice[] = someInvoices,
    stock: readonly Stock[] = [],
    complete = false,
  ) {
    const showcase = createShowcaseServiceMock({
      items: [{ ref: '99', description: 'Gone', size: '', pack: '', photoUrl: '' }],
      showPrices: false,
    });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '', component: HomePage }]),
        provideAuthServiceMock(createAuthServiceMock(user)),
        provideProductsServiceMock(
          createProductsServiceMock(
            complete
              ? []
              : [testProduct({ createdAt: { toMillis: () => now.getTime() } as never })],
          ),
        ),
        provideInvoicesServiceMock(createInvoicesServiceMock(invoices)),
        provideShowcaseServiceMock(showcase),
        provideProduceServiceMock(
          createProduceServiceMock([
            testProduce(),
            testProduce({ id: 'mango', name: 'Mango Tommy', unit: '9 ct', category: 'fruits' }),
          ]),
        ),
        provideInventoryServiceMock(createInventoryServiceMock(stock)),
      ],
    });
    useLanguage(language);
    const harness = await RouterTestingHarness.create('/');
    await harness.fixture.whenStable();
    page = harness.routeNativeElement as HTMLElement;
    return showcase;
  }

  const band = () => page.querySelector('#home-summary + ul')?.textContent ?? '';

  it('greets by first name and offers the quick actions', async () => {
    await open(testUser());
    expect(page.querySelector('h1')?.textContent).toMatch(/Good (morning|afternoon|evening), Ana/);
    const actions = [...page.querySelectorAll('nav a')].map((a) => a.textContent?.trim());
    expect(actions).toEqual(['New invoice', 'New client', 'New product', 'Price list']);
    expect(page.textContent).not.toMatch(/estimate/i);
  });

  it('shows what to collect, what is overdue and what was invoiced', async () => {
    await open(testUser());
    expect(band()).toContain('To collect');
    expect(band()).toContain('$11,740.00');
    expect(band()).toContain('2 open invoices');
    expect(band()).toContain('Overdue');
    expect(band()).toContain('$7,320.00');
    expect(band()).toContain("1 invoice · Sedano's");
    expect(band()).toContain(`Invoiced in ${year}`);
    expect(page.textContent).toContain('121291');
    expect(page.textContent).toContain('1 overdue invoice');
    expect(page.textContent).toContain("Sedano's · $7,320.00 · due 4 days ago");
    expect(page.textContent).toContain('1 product with missing data');
    expect(page.textContent).toContain(`Top clients by amount invoiced in ${year}`);
    expect(page.textContent).toContain('$720.00 collected');
    expect(page.textContent).toContain('New products');
  });

  it('hides figures at zero and says all is caught up, in Spanish too', async () => {
    const paid = someInvoices.map((i) => ({ ...i, status: 'paid' as const }));
    await open(testUser(), 'es', paid, [], true);
    expect(band()).not.toContain('Por cobrar');
    expect(band()).not.toContain('Vencidas');
    expect(band()).toContain(`Facturado en ${year}`);
    expect(band()).not.toMatch(/\$0\.00/);
    expect(page.textContent).toContain('Todo al día');
    expect(page.textContent).not.toContain('Por atender');
    expect(page.textContent).not.toContain('Productos nuevos');
  });

  it('shows no figures and no zeros before the first invoice', async () => {
    await open(testUser(), 'es', [], [], true);
    expect(page.querySelector('#home-summary')).toBeNull();
    expect(page.textContent).toContain('Todavía no hay facturas.');
    expect(page.textContent).not.toContain('Clientes con más facturado');
    expect(page.textContent).not.toMatch(/\b0\b|\$0\.00/);
  });

  it('tells administrators about website changes not published', async () => {
    const showcase = await open(testUser({ role: 'admin' }));
    expect(showcase.watch).toHaveBeenCalled();
    expect(page.textContent).toContain('2 changes not published on the website');
  });

  it('does not read the website for other users', async () => {
    const showcase = await open(testUser());
    expect(showcase.watch).not.toHaveBeenCalled();
    expect(page.textContent).not.toContain('not published');
  });

  it('shows nothing about the inventory until it is used', async () => {
    await open(testUser());
    expect(page.textContent).not.toContain('To order');
  });

  it('lists what to order, with the order ready for WhatsApp', async () => {
    await open(testUser(), 'en', someInvoices, [
      testStock({ id: 'mango', qty: 0, min: 6 }),
      testStock({ id: 'leek', qty: 9, min: 4 }),
    ]);
    await new Promise((r) => setTimeout(r));
    const card = page.querySelector('[aria-labelledby="home-inventory"]') as HTMLElement;
    expect(card.textContent).toContain('To order');
    expect(card.textContent).toContain('Mango Tommy');
    expect(card.textContent).not.toContain('Leek');
    const link = card.querySelector('a[href^="https://wa.me/"]') as HTMLAnchorElement;
    expect(decodeURIComponent(link.href)).toContain('Mango Tommy 9 ct: 0 on hand (min. 6)');
  });
});

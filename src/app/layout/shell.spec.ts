import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import {
  type AuthServiceMock,
  createAuthServiceMock,
  provideAuthServiceMock,
  testUser,
} from '../../testing/auth-service.mock';
import { buttonByText } from '../../testing/dom';
import {
  createProductsServiceMock,
  provideProductsServiceMock,
  testProduct,
} from '../../testing/products-service.mock';
import { useLanguage } from '../../testing/setup';
import {
  createShowcaseServiceMock,
  provideShowcaseServiceMock,
} from '../../testing/showcase-service.mock';
import type { UserProfile } from '../core/users/user-profile';
import { Shell } from './shell';

describe('Shell', () => {
  let auth: AuthServiceMock;
  let harness: RouterTestingHarness;
  let page: HTMLElement;

  async function open(user: UserProfile) {
    auth = createAuthServiceMock(user);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'login', children: [] },
          { path: '', component: Shell, children: [{ path: '**', children: [] }] },
        ]),
        provideAuthServiceMock(auth),
        provideProductsServiceMock(
          createProductsServiceMock([
            testProduct({ pricePerBox: 26 }),
            testProduct({ id: 'n', ref: '20' }),
          ]),
        ),
        provideShowcaseServiceMock(
          createShowcaseServiceMock({
            items: [
              {
                ref: '12',
                description: 'Mango Pulp',
                size: '',
                pack: '',
                pallet: '',
                photoUrl: '',
                price: 24,
              },
            ],
            showPrices: true,
          }),
        ),
      ],
    });
    useLanguage('en');
    harness = await RouterTestingHarness.create('/clients');
    page = harness.routeNativeElement as HTMLElement;
  }

  const navLabels = () => [...page.querySelectorAll('nav a')].map((a) => a.textContent?.trim());

  it('shows the work sections and marks the current one', async () => {
    await open(testUser());
    expect(navLabels()).toEqual([
      'Home',
      'Clients',
      'Invoices',
      'Products',
      'Catalog',
      'Prices',
      'USDA Market',
      'Inventory',
      'Price list',
      'Price history',
    ]);
    const current = [...page.querySelectorAll('nav a[aria-current=page]')];
    expect(current.map((a) => a.textContent?.trim())).toEqual(['Clients']);
  });

  it('adds Users for administrators only', async () => {
    await open(testUser({ role: 'admin' }));
    expect(navLabels()).toContain('Users');
  });

  it('counts the product changes not yet on the website next to Website', async () => {
    await open(testUser({ role: 'admin' }));
    await harness.fixture.whenStable();
    const link = [...page.querySelectorAll('nav a')].find((a) =>
      a.textContent?.includes('Website'),
    );
    expect(link?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Website 2 2 changes not published',
    );
  });

  it('shows who is signed in', async () => {
    await open(testUser());
    expect(page.textContent).toContain('Ana Pérez');
    expect(page.textContent).toContain('ana@example.com');
    expect(page.textContent).toContain('AP');
  });

  it('switches language from the sidebar', async () => {
    await open(testUser());
    buttonByText(page, 'es Español').click();
    await harness.fixture.whenStable();
    expect(navLabels()).toEqual([
      'Inicio',
      'Clientes',
      'Facturas',
      'Productos',
      'Catálogo',
      'Precios',
      'Mercado USDA',
      'Inventario',
      'Lista de precios',
      'Historial de precios',
    ]);
  });

  it('signs out and returns to the login page', async () => {
    await open(testUser());
    (page.querySelector('[aria-label="Sign out"]') as HTMLButtonElement).click();
    await harness.fixture.whenStable();
    expect(auth.logout).toHaveBeenCalled();
    expect(TestBed.inject(Router).url).toBe('/login');
  });

  it('opens and closes the menu on small screens', async () => {
    await open(testUser());
    const toggle = page.querySelector('[aria-controls=navigation]') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    await harness.fixture.whenStable();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await harness.fixture.whenStable();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('makes the open menu a modal drawer and returns focus when it closes', async () => {
    await open(testUser());
    const toggle = page.querySelector('[aria-controls=navigation]') as HTMLButtonElement;
    const drawer = page.querySelector('#navigation') as HTMLElement;
    const main = page.querySelector('main') as HTMLElement;
    expect(drawer.getAttribute('role')).toBeNull();
    expect(main.inert).toBe(false);

    toggle.click();
    await harness.fixture.whenStable();
    const close = drawer.querySelector('[aria-label="Close menu"]') as HTMLButtonElement;
    expect(drawer.getAttribute('role')).toBe('dialog');
    expect(drawer.getAttribute('aria-modal')).toBe('true');
    expect(main.inert).toBe(true);
    expect((page.querySelector('header') as HTMLElement).inert).toBe(true);
    expect(document.activeElement).toBe(close);

    close.click();
    await harness.fixture.whenStable();
    expect(drawer.getAttribute('role')).toBeNull();
    expect(main.inert).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);
  });
});

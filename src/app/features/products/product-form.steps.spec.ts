import { provideProductCostsServiceMock } from '../../../testing/product-costs-service.mock';
import { TestBed } from '@angular/core/testing';
import {
  RouteReuseStrategy,
  Router,
  provideRouter,
  withComponentInputBinding,
} from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import {
  createAuthServiceMock,
  provideAuthServiceMock,
  testUser,
} from '../../../testing/auth-service.mock';
import { type } from '../../../testing/dom';
import {
  type ProductsServiceMock,
  createProductsServiceMock,
  provideProductsServiceMock,
  testProduct,
} from '../../../testing/products-service.mock';
import { useLanguage } from '../../../testing/setup';
import { AppRouteReuseStrategy } from '../../core/route-reuse.strategy';
import { ProductForm } from './product-form';

const list = [
  testProduct({ id: 'a', ref: '01', description: 'Chicoticos Jamon', category: 'Snacks' }),
  testProduct({ id: 'b', ref: '02', description: 'Mango Pulp', category: 'Frutas' }),
  testProduct({ id: 'c', ref: '03', description: 'Chicoticos Queso', category: 'Snacks' }),
  testProduct({ id: 'd', ref: '04', description: 'Coconut Water', category: 'Bebidas' }),
];

/** jsdom has no modal dialogs: open and close just toggle the attribute. */
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

describe('ProductForm previous / next', () => {
  let products: ProductsServiceMock;
  let harness: RouterTestingHarness;
  let router: Router;

  const page = () => harness.routeNativeElement as HTMLElement;
  const desktopNav = () => page().querySelector('nav.max-md\\:hidden') as HTMLElement | null;
  const navButton = (text: 'Previous' | 'Next') =>
    [...(desktopNav()?.querySelectorAll('button') ?? [])].find((b) =>
      b.textContent?.includes(text),
    ) as HTMLButtonElement;
  const position = () =>
    desktopNav()?.querySelector('span[aria-hidden="true"]')?.textContent?.trim();
  const settle = async () => {
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();
  };

  async function open(url: string) {
    products = createProductsServiceMock(list);
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'products/:id', component: ProductForm, data: { freshPerParam: true } },
            { path: 'products', children: [] },
          ],
          withComponentInputBinding(),
        ),
        { provide: RouteReuseStrategy, useClass: AppRouteReuseStrategy },
        provideProductsServiceMock(products),
        provideProductCostsServiceMock(),
        provideAuthServiceMock(createAuthServiceMock(testUser())),
      ],
    });
    useLanguage('en');
    harness = await RouterTestingHarness.create(url);
    router = TestBed.inject(Router);
    await settle();
  }

  it('moves through the whole list by reference when it came without filters', async () => {
    await open('/products/b');
    expect(position()).toBe('2 of 4');
    navButton('Next').click();
    await settle();
    expect(router.url).toBe('/products/c');
    expect(page().querySelector('h1')?.textContent).toContain('Chicoticos Queso');
    expect(position()).toBe('3 of 4');
  });

  it('follows the search and category the list had, and Back keeps them', async () => {
    await open('/products/a?category=Snacks&q=chicoticos');
    expect(position()).toBe('1 of 2');
    expect(navButton('Previous').disabled).toBe(true);
    navButton('Next').click();
    await settle();
    expect(router.url).toBe('/products/c?q=chicoticos&category=Snacks');
    expect(navButton('Next').disabled).toBe(true);
    const back = page().querySelector('a[href^="/products?"]') as HTMLAnchorElement;
    expect(back.getAttribute('href')).toBe('/products?q=chicoticos&category=Snacks');
  });

  it('sends Back to the page that holds the product', async () => {
    await open('/products/d?size=25');
    const back = page().querySelector('a[href^="/products"]') as HTMLAnchorElement;
    expect(back.getAttribute('href')).toBe('/products');
  });

  it('moves with the arrow keys, but not while typing in a field', async () => {
    await open('/products/b');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    await settle();
    expect(router.url).toBe('/products/a');

    const input = page().querySelector('input') as HTMLInputElement;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await settle();
    expect(router.url).toBe('/products/a');
  });

  it('asks before leaving unsaved changes, and can discard them', async () => {
    await open('/products/b');
    type(page(), 'Description', 'Mango Pulp 2');
    harness.fixture.detectChanges();
    navButton('Next').click();
    await settle();
    const dialog = page().querySelector('dialog[aria-labelledby="unsaved-title"]');
    expect(dialog?.hasAttribute('open')).toBe(true);
    expect(router.url).toBe('/products/b');

    const keep = [...dialog!.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Keep editing'),
    )!;
    keep.click();
    await settle();
    expect(dialog?.hasAttribute('open')).toBe(false);
    expect(router.url).toBe('/products/b');

    navButton('Next').click();
    await settle();
    [...dialog!.querySelectorAll('button')]
      .find((b) => b.textContent?.includes('Discard changes'))!
      .click();
    await settle();
    expect(router.url).toBe('/products/c');
    expect(products.save).not.toHaveBeenCalled();
  });

  it('can save and then open the next product', async () => {
    await open('/products/b');
    type(page(), 'Description', 'Mango Pulp 2');
    harness.fixture.detectChanges();
    navButton('Next').click();
    await settle();
    [...page().querySelectorAll('dialog button')]
      .find((b) => b.textContent?.includes('Save and continue'))!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    await settle();
    expect(products.save).toHaveBeenCalledWith(
      'b',
      expect.objectContaining({ description: 'Mango Pulp 2' }),
      { kind: 'keep' },
      list[1],
      { back: { kind: 'keep' }, case: { kind: 'keep' } },
    );
    expect(router.url).toBe('/products/c');
    expect(page().textContent).toContain('Mango Pulp 2');
  });
});

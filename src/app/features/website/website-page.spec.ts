import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { buttonByText } from '../../../testing/dom';
import {
  createProductsServiceMock,
  provideProductsServiceMock,
  testProduct,
} from '../../../testing/products-service.mock';
import { useLanguage } from '../../../testing/setup';
import {
  type ShowcaseServiceMock,
  createShowcaseServiceMock,
  provideShowcaseServiceMock,
} from '../../../testing/showcase-service.mock';
import type { Product } from '../../core/products/product';
import { type Showcase, planShowcase } from '../../core/website/showcase';
import { WebsitePage } from './website-page';

describe('WebsitePage', () => {
  let harness: RouterTestingHarness;
  let page: HTMLElement;
  let showcase: ShowcaseServiceMock;
  const catalog = [
    testProduct({ pricePerBox: 24, notes: 'internal' }),
    testProduct({ id: 'guava', ref: '13', description: 'Guava Paste' }),
    testProduct({ id: 'old', ref: '14', description: 'Old Jam', active: false }),
  ];

  async function settle() {
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  async function open(published: Showcase | null, products: readonly Product[] = catalog) {
    showcase = createShowcaseServiceMock(published);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'website', component: WebsitePage }]),
        provideProductsServiceMock(createProductsServiceMock(products)),
        provideShowcaseServiceMock(showcase),
      ],
    });
    useLanguage('en');
    harness = await RouterTestingHarness.create('/website');
    await settle();
    page = harness.routeNativeElement as HTMLElement;
  }

  it('says when nothing was published and publishes active products with prices', async () => {
    await open(null);
    expect(page.textContent).toContain('Nothing has been published yet');
    expect(page.textContent).toContain('2 products will be published');
    expect(page.textContent).toContain(
      '1 active product without a price goes out without a price.',
    );
    expect(page.textContent).toContain('1 inactive product is left out.');
    buttonByText(page, 'Publish to the website').click();
    await settle();
    const [items, prices] = showcase.publish.mock.calls[0];
    expect(prices).toBe(true);
    expect(items.map((i) => i.ref)).toEqual(['12', '13']);
    expect(items[0]).toMatchObject({ price: 24 });
    expect(JSON.stringify(items)).not.toContain('internal');
    expect(page.textContent).toContain(
      'Published. Anyone who opens the website sees the changes now',
    );
  });

  it('starts with the last choice and can publish without prices', async () => {
    await open({ items: [], showPrices: false });
    const box = page.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    expect(box.checked).toBe(false);
    buttonByText(page, 'Publish to the website').click();
    await settle();
    const [items, prices] = showcase.publish.mock.calls[0];
    expect(prices).toBe(false);
    expect(items.some((i) => 'price' in i)).toBe(false);
  });

  it('says the website is up to date when nothing changed since publishing', async () => {
    await open({ items: planShowcase(catalog, true).items, showPrices: true });
    expect(page.textContent).toContain('The website is up to date');
  });

  it('lists what changed since the last publication and clears it after publishing', async () => {
    await open({ items: planShowcase(catalog, true).items, showPrices: true }, [
      { ...catalog[0], pricePerBox: 26, size: '14 oz' },
      { ...catalog[1], active: false },
      catalog[2],
    ]);
    const text = page.textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('2 changes are not on the website yet.');
    expect(text).toContain('Price per box: $24.00 changes to $26.00');
    expect(text).toContain('Size / weight: empty changes to 14 oz');
    expect(text).toContain('Ref. 13 · Guava Paste');
    expect(text).toContain('Leaves the website: it is inactive');
    expect(text).not.toContain('internal');

    buttonByText(page, 'Publish to the website').click();
    await settle();
    expect(page.textContent).toContain('The website is up to date');
  });
});

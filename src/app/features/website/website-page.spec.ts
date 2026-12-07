import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { vi } from 'vitest';
import { buttonByText } from '../../../testing/dom';
import {
  createProductsServiceMock,
  provideProductsServiceMock,
  testProduct,
} from '../../../testing/products-service.mock';
import { useLanguage } from '../../../testing/setup';
import type { Showcase, ShowcaseItem } from '../../core/website/showcase';
import { ShowcaseService } from '../../core/website/showcase.service';
import { WebsitePage } from './website-page';

describe('WebsitePage', () => {
  let harness: RouterTestingHarness;
  let page: HTMLElement;
  let showcase: {
    get: ReturnType<typeof vi.fn<() => Promise<Showcase | null>>>;
    publish: ReturnType<
      typeof vi.fn<(items: readonly ShowcaseItem[], prices: boolean) => Promise<void>>
    >;
  };

  async function settle() {
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  async function open(published: Showcase | null) {
    showcase = {
      get: vi.fn(async () => published),
      publish: vi.fn(async () => undefined),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'website', component: WebsitePage }]),
        provideProductsServiceMock(
          createProductsServiceMock([
            testProduct({ pricePerBox: 24, notes: 'internal' }),
            testProduct({ id: 'guava', ref: '13', description: 'Guava Paste' }),
            testProduct({ id: 'old', ref: '14', description: 'Old Jam', active: false }),
          ]),
        ),
        { provide: ShowcaseService, useValue: showcase },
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
});

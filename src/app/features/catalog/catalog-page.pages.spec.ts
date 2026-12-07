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
import { PdfService } from '../../core/pdf/pdf.service';
import { CatalogPage } from './catalog-page';

describe('CatalogPage pages', () => {
  const pdf = {
    catalog: vi.fn(async () => new Blob(['%PDF'])),
    download: vi.fn(),
    open: vi.fn(),
  };
  let harness: RouterTestingHarness;
  let page: HTMLElement;

  async function settle() {
    harness.detectChanges();
    await harness.fixture.whenStable();
  }

  it('draws one page at a time but puts every chosen product in the PDF', async () => {
    pdf.catalog.mockClear();
    const many = Array.from({ length: 40 }, (_, i) =>
      testProduct({
        id: `p${i + 1}`,
        ref: String(i + 1),
        description: `Item ${i + 1}`,
        // Complete, so the catalog never leaves them out for missing data.
        upc: `7000000000${i + 10}`,
        size: '14 oz',
        pack: '24',
        qtyPerPallet: '120',
        pricePerBox: 20,
        photoUrl: 'https://example.test/item.webp',
      }),
    );
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'catalog', component: CatalogPage }]),
        provideProductsServiceMock(createProductsServiceMock(many)),
        { provide: PdfService, useValue: pdf },
      ],
    });
    useLanguage('en');
    harness = await RouterTestingHarness.create('/catalog');
    await harness.fixture.whenStable();
    page = harness.routeNativeElement as HTMLElement;

    expect(page.querySelectorAll('tbody tr')).toHaveLength(25);
    expect(page.textContent).toContain('40 products in the catalog');
    (page.querySelector('[aria-label="Next page"]') as HTMLButtonElement).click();
    await settle();
    expect(page.querySelectorAll('tbody tr')).toHaveLength(15);
    expect(page.textContent).toContain('26–40 of 40');

    // "Uncheck all" reaches the products on the other page too.
    buttonByText(page, 'Uncheck all').click();
    await settle();
    expect(page.textContent).toContain('0 products in the catalog');
    buttonByText(page, 'Check all').click();
    await settle();

    buttonByText(page, 'Download PDF').click();
    await settle();
    const [products] = pdf.catalog.mock.calls[0] as unknown as [{ id: string }[]];
    expect(products).toHaveLength(40);
  });

  it('returns to the first page after a new search', async () => {
    const many = Array.from({ length: 40 }, (_, i) =>
      testProduct({
        id: `p${i + 1}`,
        ref: String(i + 1),
        description: `Item ${i + 1}`,
        // Complete, so the catalog never leaves them out for missing data.
        upc: `7000000000${i + 10}`,
        size: '14 oz',
        pack: '24',
        qtyPerPallet: '120',
        pricePerBox: 20,
        photoUrl: 'https://example.test/item.webp',
      }),
    );
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'catalog', component: CatalogPage }]),
        provideProductsServiceMock(createProductsServiceMock(many)),
        { provide: PdfService, useValue: pdf },
      ],
    });
    useLanguage('en');
    harness = await RouterTestingHarness.create('/catalog');
    page = harness.routeNativeElement as HTMLElement;
    (page.querySelector('[aria-label="Page 2"]') as HTMLButtonElement).click();
    await settle();
    const input = page.querySelector('input[type=search]') as HTMLInputElement;
    input.value = 'item';
    input.dispatchEvent(new Event('input'));
    await settle();
    expect(page.textContent).toContain('1–25 of 40');
  });
});

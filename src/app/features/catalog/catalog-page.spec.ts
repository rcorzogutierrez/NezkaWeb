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

/** A product with every catalog field filled in. */
function complete(overrides: Parameters<typeof testProduct>[0] = {}) {
  return testProduct({
    upc: '0123456789012',
    size: '14 oz',
    pack: '12',
    qtyPerPallet: '80',
    pricePerBox: 24,
    photoUrl: 'https://example.com/p.webp',
    ...overrides,
  });
}

describe('CatalogPage', () => {
  const pdf = {
    catalog: vi.fn(async () => new Blob(['%PDF'])),
    download: vi.fn(),
    open: vi.fn(),
  };
  let harness: RouterTestingHarness;
  let page: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'catalog', component: CatalogPage }]),
        provideProductsServiceMock(
          createProductsServiceMock([
            complete(),
            complete({ id: 'guava', ref: '13', description: 'Guava Paste', category: 'Despensa' }),
            complete({ id: 'old', ref: '14', description: 'Old Jam', active: false }),
            complete({ id: 'nopr', ref: '15', description: 'Coconut Water', pricePerBox: 0 }),
            complete({ id: 'nophoto', ref: '16', description: 'Plantain Chips', photoUrl: '' }),
          ]),
        ),
        { provide: PdfService, useValue: pdf },
      ],
    });
    useLanguage('en');
    harness = await RouterTestingHarness.create('/catalog');
    await harness.fixture.whenStable();
    page = harness.routeNativeElement as HTMLElement;
  });

  async function settle() {
    harness.detectChanges();
    await harness.fixture.whenStable();
  }

  it('starts with every active product and downloads the chosen ones', async () => {
    expect(page.textContent).toContain('3 products in the catalog');
    const guava = page.querySelector<HTMLInputElement>(
      '[aria-label="Include Guava Paste in the catalog"]',
    )!;
    guava.checked = false;
    guava.dispatchEvent(new Event('change'));
    await settle();
    expect(page.textContent).toContain('2 products in the catalog');

    buttonByText(page, 'Download PDF').click();
    await settle();
    const [products, showPrices] = pdf.catalog.mock.calls[0] as unknown as [
      { id: string }[],
      boolean,
    ];
    expect(products.map((p) => p.id)).toEqual(['mango', 'nophoto']);
    expect(showPrices).toBe(true);
    expect(pdf.download).toHaveBeenCalledWith(
      expect.any(Blob),
      expect.stringMatching(/^Catalogo_Elpidio_Jr_\d{4}-\d{2}-\d{2}\.pdf$/),
    );
  });

  it('makes the catalog of one category, split by category when asked', async () => {
    const select = page.querySelector('#catalog-category') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent!.trim())).toContain('Despensa (1)');
    select.value = 'Despensa';
    select.dispatchEvent(new Event('change'));
    await settle();
    expect(page.textContent).toContain('1 product in the catalog');
    const split = [...page.querySelectorAll('label')]
      .find((l) => l.textContent?.includes('Split by category'))!
      .querySelector('input')!;
    split.click();
    await settle();
    buttonByText(page, 'Download PDF').click();
    await settle();
    const [products, , , byCategory] = pdf.catalog.mock.calls.at(-1) as unknown as [
      { id: string }[],
      boolean,
      string,
      boolean,
    ];
    expect(products.map((p) => p.id)).toEqual(['guava']);
    expect(byCategory).toBe(true);
  });

  it('adds inactive products only when asked', async () => {
    const inactive = [...page.querySelectorAll('label')]
      .find((l) => l.textContent?.includes('Include inactive products'))!
      .querySelector('input')!;
    inactive.checked = true;
    inactive.dispatchEvent(new Event('change'));
    await settle();
    expect(page.textContent).toContain('4 products in the catalog');
  });

  function option(text: string): HTMLInputElement {
    return [...page.querySelectorAll('label')]
      .find((l) => l.textContent?.includes(text))!
      .querySelector('input')!;
  }

  it('leaves out only products without a price by default', async () => {
    expect(page.textContent).toContain('3 products in the catalog');
    expect(page.textContent).toContain('1 product left out for missing data');
    expect(page.textContent).toContain('Left out, missing: price');
    expect(page.textContent).not.toContain('Left out, missing: photo');
    expect(option('Leave out products without a price').checked).toBe(true);
    expect(option('Leave out products without photo').checked).toBe(false);
    const coconut = page.querySelector<HTMLInputElement>(
      '[aria-label="Include Coconut Water in the catalog"]',
    )!;
    expect(coconut.checked).toBe(false);
    expect(coconut.disabled).toBe(true);
  });

  it('leaves out products with other missing data, or none, when asked', async () => {
    const other = option('Leave out products without photo');
    other.checked = true;
    other.dispatchEvent(new Event('change'));
    await settle();
    expect(page.textContent).toContain('2 products in the catalog');
    expect(page.textContent).toContain('Left out, missing: photo');

    const price = option('Leave out products without a price');
    price.checked = false;
    price.dispatchEvent(new Event('change'));
    other.checked = false;
    other.dispatchEvent(new Event('change'));
    await settle();
    expect(page.textContent).toContain('4 products in the catalog');
    expect(page.textContent).not.toContain('left out for missing data');
  });

  it('does not need prices in the catalog without prices', async () => {
    const prices = option('Show prices');
    prices.checked = false;
    prices.dispatchEvent(new Event('change'));
    await settle();
    expect(page.textContent).toContain('4 products in the catalog');
    expect(page.textContent).not.toContain('Leave out products without a price');
  });
  describe('product detail', () => {
    const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    beforeEach(() => {
      // jsdom has no modal dialogs.
      proto['showModal'] = function (this: HTMLDialogElement) {
        this.open = true;
      };
      proto['close'] = function (this: HTMLDialogElement) {
        this.open = false;
        this.dispatchEvent(new Event('close'));
      };
    });
    afterEach(() => {
      delete proto['showModal'];
      delete proto['close'];
    });

    function detail(): HTMLDialogElement | null {
      return page.querySelector('app-catalog-product-detail dialog');
    }

    async function open(name: string) {
      const button = [...page.querySelectorAll<HTMLButtonElement>('tbody button')].find((b) =>
        b.textContent?.includes(name),
      )!;
      button.click();
      await settle();
    }

    it('opens from the product name and shows its data', async () => {
      expect(detail()).toBeNull();
      await open('Mango Pulp');
      const dialog = detail()!;
      expect(dialog.open).toBe(true);
      expect(dialog.textContent).toContain('Product 1 of 4');
      expect(dialog.textContent).toContain('Ref. 12');
      expect(dialog.textContent).toContain('Mango Pulp');
      expect(dialog.textContent).toContain('$24.00');
      expect(dialog.textContent).toContain('FOB price, Miami, FL. Delivery not included.');
      expect(dialog.textContent).toContain('0123456789012');
      expect(dialog.textContent).toContain('14 oz');
      expect(dialog.textContent).toContain('80');
      expect(dialog.querySelector('[aria-label="Zoom the photo of Mango Pulp"]')).not.toBeNull();
    });

    it('opens from a click anywhere on the row but not from the checkbox', async () => {
      const checkbox = page.querySelector<HTMLInputElement>(
        '[aria-label="Include Guava Paste in the catalog"]',
      )!;
      checkbox.click();
      await settle();
      expect(detail()).toBeNull();
      checkbox.closest('tr')!.querySelector<HTMLElement>('td:nth-child(4)')!.click();
      await settle();
      expect(detail()?.textContent).toContain('Guava Paste');
    });

    it('walks to the next and previous product with buttons and arrow keys', async () => {
      await open('Mango Pulp');
      const previous = detail()!.querySelector<HTMLButtonElement>(
        '[aria-label="Previous product"]',
      )!;
      expect(previous.disabled).toBe(true);
      detail()!.querySelector<HTMLButtonElement>('[aria-label="Next product"]')!.click();
      await settle();
      expect(detail()!.textContent).toContain('Guava Paste');
      detail()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      await settle();
      expect(detail()!.textContent).toContain('Coconut Water');
      expect(detail()!.textContent).toContain('Left out, missing: price');
      detail()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      await settle();
      expect(detail()!.textContent).toContain('Guava Paste');
    });

    it('takes a product out of the catalog from the detail and closes', async () => {
      await open('Guava Paste');
      const include = [...detail()!.querySelectorAll('label')]
        .find((l) => l.textContent?.includes('Include in the catalog'))!
        .querySelector('input')!;
      include.checked = false;
      include.dispatchEvent(new Event('change'));
      await settle();
      expect(page.textContent).toContain('2 products in the catalog');
      detail()!.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click();
      await settle();
      expect(detail()).toBeNull();
    });
  });

  describe('sharing', () => {
    const nav = navigator as Navigator & Record<string, unknown>;
    const original = { share: nav.share, canShare: nav.canShare };

    function stubShare(share: ((data: ShareData) => Promise<void>) | undefined) {
      Object.defineProperty(nav, 'share', { value: share, configurable: true });
      Object.defineProperty(nav, 'canShare', {
        value: share ? () => true : undefined,
        configurable: true,
      });
    }

    beforeEach(() => {
      pdf.catalog.mockClear();
      pdf.download.mockClear();
    });

    afterEach(() => {
      Object.defineProperty(nav, 'share', { value: original.share, configurable: true });
      Object.defineProperty(nav, 'canShare', { value: original.canShare, configurable: true });
    });

    it('opens the device share menu with the catalog PDF', async () => {
      const share = vi.fn<(data: ShareData) => Promise<void>>(async () => undefined);
      stubShare(share);
      buttonByText(page, 'Share').click();
      await settle();
      await settle();
      const data = share.mock.calls[0][0];
      const file = data.files![0];
      expect(file.type).toBe('application/pdf');
      expect(file.name).toMatch(/^Catalogo_Elpidio_Jr_.*\.pdf$/);
      expect(data.text).toContain('Prices FOB Miami, FL. Delivery not included.');
      expect(pdf.download).not.toHaveBeenCalled();
      expect(page.textContent).not.toContain('Open WhatsApp');
    });

    it('asks for another tap when the phone blocks the share menu', async () => {
      const share = vi
        .fn<(data: ShareData) => Promise<void>>(async () => undefined)
        .mockRejectedValueOnce(new DOMException('no gesture', 'NotAllowedError'));
      stubShare(share);
      buttonByText(page, 'Share').click();
      await vi.waitFor(async () => {
        await settle();
        expect(page.textContent).toContain('The PDF is ready');
      });
      buttonByText(page, 'Share PDF').click();
      await settle();
      await settle();
      expect(share).toHaveBeenCalledTimes(2);
      expect(pdf.catalog).toHaveBeenCalledTimes(1);
      expect(page.textContent).not.toContain('The PDF is ready');
    });

    it('downloads the PDF and offers WhatsApp and email where files cannot be shared', async () => {
      stubShare(undefined);
      buttonByText(page, 'Share').click();
      await settle();
      await settle();
      expect(pdf.download).toHaveBeenCalled();
      const links = [...page.querySelectorAll<HTMLAnchorElement>('a[href]')].map((a) => a.href);
      expect(links.some((h) => h.startsWith('https://wa.me/?text='))).toBe(true);
      expect(links.some((h) => h.startsWith('mailto:?subject='))).toBe(true);
      expect(page.textContent).toContain('attach it to the message');
    });
  });
});

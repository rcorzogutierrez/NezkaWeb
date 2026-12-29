import {
  createProductCostsServiceMock,
  provideProductCostsServiceMock,
} from '../../../testing/product-costs-service.mock';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import {
  createProductsServiceMock,
  provideProductsServiceMock,
  testProduct,
} from '../../../testing/products-service.mock';
import {
  createProduceServiceMock,
  provideProduceServiceMock,
  testProduce,
} from '../../../testing/produce-service.mock';
import { buttonByText } from '../../../testing/dom';
import { useLanguage } from '../../../testing/setup';
import {
  createAuthServiceMock,
  provideAuthServiceMock,
  testUser,
} from '../../../testing/auth-service.mock';
import { PdfService } from '../../core/pdf/pdf.service';
import { ProductsPage } from './products-page';

const mango = testProduct({
  id: 'mango',
  ref: '2',
  description: 'Mango Pulp',
  upc: '012345678905',
  size: '14 oz',
  pack: '24',
  qtyPerPallet: '120',
  pricePerBox: 24,
  photoUrl: 'https://example.test/mango.webp',
  boxWeight: 13,
});
const guava = testProduct({ id: 'guava', ref: '10', description: 'Guayaba en almíbar' });
const old = testProduct({
  ...mango,
  id: 'old',
  ref: '30',
  description: 'Tamarindo',
  active: false,
});

describe('ProductsPage', () => {
  let harness: RouterTestingHarness;
  let page: HTMLElement;
  const files = {
    download: vi.fn(),
    costSheet: vi.fn(async () => new Blob(['%PDF'])),
    open: vi.fn(),
  };
  let auth = createAuthServiceMock(testUser({ role: 'admin' }));

  let products: ReturnType<typeof createProductsServiceMock>;
  let produce: ReturnType<typeof createProduceServiceMock>;

  async function open(
    url: string,
    list = [mango, guava, old],
    produceList = [testProduce({ code: 'LK' })],
    costs = createProductCostsServiceMock(),
  ) {
    products = createProductsServiceMock(list);
    produce = createProduceServiceMock(produceList);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'products', component: ProductsPage }], withComponentInputBinding()),
        provideProductsServiceMock(products),
        provideProductCostsServiceMock(costs),
        provideProduceServiceMock(produce),
        { provide: PdfService, useValue: files },
        provideAuthServiceMock(auth),
      ],
    });
    useLanguage('en');
    harness = await RouterTestingHarness.create(url);
    page = harness.routeNativeElement as HTMLElement;
  }

  // The product list, not the tables of the data tasks above it.
  const rows = () => [...page.querySelectorAll('tbody tr')].filter((r) => !r.closest('details'));
  const costButton = () =>
    [...page.querySelectorAll('button')].find((b) => b.textContent?.includes('Costs & weights'));
  const names = () =>
    rows().map((r) =>
      r
        .querySelector('td:nth-child(3) a')
        ?.textContent?.replace(/^.*\. /, '')
        .trim(),
    );

  it('lists the products with photo, UPC, price and what is missing', async () => {
    await open('/products');
    expect(names()).toEqual(['Mango Pulp', 'Guayaba en almíbar', 'Tamarindo']);
    const [first, second] = rows();
    expect(first.querySelector('img')?.getAttribute('src')).toBe(mango.photoUrl);
    expect(first.textContent).toContain('UPC 012345678905');
    expect(first.textContent).toContain('$24.00');
    expect(first.textContent).not.toContain('Missing:');
    expect(second.textContent).toContain('No UPC');
    expect(second.textContent).toContain(
      'Missing: UPC, size, pack, cases/pallet, price, photo, gross weight',
    );
    expect(page.textContent).toContain('3 products');
  });

  it('opens a photo on the whole screen straight from the list, without opening the product', async () => {
    const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    // jsdom has no modal dialogs.
    proto['showModal'] = function (this: HTMLDialogElement) {
      this.open = true;
    };
    try {
      await open('/products');
      const router = TestBed.inject(Router);
      expect(page.querySelector('app-photo-zoom')).toBeNull();
      // Only products with a photo get the button.
      expect(rows()[1].querySelector('button[aria-label^="Enlarge"]')).toBeNull();
      const zoom = rows()[0].querySelector<HTMLButtonElement>('button[aria-label^="Enlarge"]')!;
      expect(zoom.getAttribute('aria-label')).toBe('Enlarge the photo of Mango Pulp');
      zoom.click();
      await harness.fixture.whenStable();
      const dialog = page.querySelector<HTMLDialogElement>('app-photo-zoom dialog')!;
      expect(dialog.open).toBe(true);
      expect(dialog.querySelector('img')?.getAttribute('src')).toBe(mango.photoUrl);
      expect(dialog.getAttribute('aria-label')).toBe('Photo of Mango Pulp');
      expect(router.url).toBe('/products');
    } finally {
      delete proto['showModal'];
    }
  });

  it('shows the private cost under the price only when it was loaded (administrators)', async () => {
    const hidden = createProductCostsServiceMock();
    hidden.costs.set(undefined);
    await open('/products', undefined, undefined, hidden);
    expect(rows().some((r) => r.textContent?.includes('Cost'))).toBe(false);

    TestBed.resetTestingModule();
    await open('/products', undefined, undefined, createProductCostsServiceMock({ mango: 12.4 }));
    const [first, second] = rows();
    expect(first.textContent).toContain('Cost $12.40');
    expect(second.textContent).toContain('Cost —');
  });

  it('only administrators get the costs and weights sheet', async () => {
    auth = createAuthServiceMock(testUser({ role: 'user' }));
    await open('/products', undefined, undefined, createProductCostsServiceMock({ mango: 12.4 }));
    expect(costButton()).toBeUndefined();
    auth = createAuthServiceMock(testUser({ role: 'admin' }));
  });

  it('opens the costs and weights sheet of the listed products, with their costs', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    await open(
      '/products?status=active&q=mango',
      undefined,
      undefined,
      createProductCostsServiceMock({ mango: 12.4 }),
    );
    const button = costButton() as HTMLButtonElement;
    expect(button.textContent).toContain('Private');
    button.click();
    await harness.fixture.whenStable();
    expect(files.costSheet).toHaveBeenCalledOnce();
    const [input] = files.costSheet.mock.calls[0] as unknown as [
      { products: { id: string }[]; costs: Map<string, number>; scope: string },
    ];
    expect(input.products.map((p) => p.id)).toEqual(['mango']);
    expect(input.costs.get('mango')).toBe(12.4);
    expect(input.scope).toBe('All categories · Active · Search: mango · 1 product');
    expect(files.open).toHaveBeenCalledOnce();
  });

  it('says so when the costs and weights sheet fails, until it works again', async () => {
    const tab = { close: vi.fn() } as unknown as Window;
    vi.spyOn(window, 'open').mockReturnValue(tab);
    files.costSheet.mockRejectedValueOnce(new Error('jsPDF failed'));
    await open('/products', undefined, undefined, createProductCostsServiceMock({ mango: 12.4 }));
    const message = 'Could not create the costs and weights PDF. Please try again.';

    (costButton() as HTMLButtonElement).click();
    await harness.fixture.whenStable();
    expect(page.textContent).toContain(message);
    expect(tab.close).toHaveBeenCalledOnce();

    (costButton() as HTMLButtonElement).click();
    await harness.fixture.whenStable();
    expect(page.textContent).not.toContain(message);
  });

  it('searches and keeps the search in the URL', async () => {
    await open('/products');
    const input = page.querySelector('input[type=search]') as HTMLInputElement;
    input.value = 'almibar';
    input.dispatchEvent(new Event('input'));
    await harness.fixture.whenStable();
    expect(names()).toEqual(['Guayaba en almíbar']);
    expect(TestBed.inject(Router).url).toBe('/products?q=almibar');
  });

  it('reads the filters from the URL', async () => {
    await open('/products?status=inactive');
    expect(names()).toEqual(['Tamarindo']);
  });

  it('filters by missing data', async () => {
    await open('/products?missing=photo');
    expect(names()).toEqual(['Guayaba en almíbar']);
    const select = page.querySelector('#product-missing') as HTMLSelectElement;
    select.value = 'any';
    select.dispatchEvent(new Event('change'));
    await harness.fixture.whenStable();
    expect(names()).toEqual(['Guayaba en almíbar']);
    expect(TestBed.inject(Router).url).toBe('/products?missing=any');
  });

  it('administrators filter the products without a private cost', async () => {
    await open('/products', undefined, undefined, createProductCostsServiceMock({ mango: 12.4 }));
    const select = page.querySelector('#product-missing') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent?.trim())).toContain('No cost (private)');
    select.value = 'cost';
    select.dispatchEvent(new Event('change'));
    await harness.fixture.whenStable();
    expect(names()).toEqual(['Guayaba en almíbar', 'Tamarindo']);
    expect(TestBed.inject(Router).url).toBe('/products?missing=cost');
  });

  it('others get no cost filter, and a cost filter in the URL filters nothing', async () => {
    const hidden = createProductCostsServiceMock();
    hidden.costs.set(undefined);
    await open('/products?missing=cost', undefined, undefined, hidden);
    const select = page.querySelector('#product-missing') as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).not.toContain('cost');
    expect(names()).toEqual(['Mango Pulp', 'Guayaba en almíbar', 'Tamarindo']);
  });

  it('filters the products without a gross case weight', async () => {
    await open('/products?missing=boxWeight');
    expect(names()).toEqual(['Guayaba en almíbar']);
    expect(page.textContent).toContain('No gross case weight');
  });

  it('sorts out the sizes only after showing the changes', async () => {
    await open('/products', [
      testProduct({ id: 'a', ref: '60', description: 'Wafer', size: '3.52OZ (100GR)' }),
      testProduct({ id: 'b', ref: '51', description: 'Bags', size: '11.5X6.5X21' }),
      testProduct({ id: 'c', ref: '64', description: 'Mayo', size: '17.64 FL OZ (490GR)' }),
      testProduct({
        id: 'd',
        ref: '9',
        description: 'Done',
        size: '250 g',
        sizeValue: 250,
        sizeUnit: 'g',
      }),
    ]);
    const card = page.querySelector('[aria-labelledby=sizes-title]')!;
    const text = card.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('3.52OZ (100GR) → 3.52 oz');
    expect(text).toContain('= 99.79 g · 0.22 lb');
    expect(text).toContain('written: 100 g · worked out: 99.79 g');
    expect(text).toContain('1 had two units');
    expect(text).toContain('1 are measures');
    expect(text).toContain('11.5X6.5X21 → 11.5X6.5X21');
    expect(text).toContain('Volume and weight mixed');
    expect(text).not.toContain('Done');
    buttonByText(page, 'Save 2 sizes').click();
    await harness.fixture.whenStable();
    expect(products.setSizes).toHaveBeenCalledWith([
      { id: 'a', size: '3.52 oz', sizeValue: 3.52, sizeUnit: 'oz' },
      { id: 'b', size: '11.5X6.5X21', sizeValue: 0, sizeUnit: 'text' },
    ]);
  });

  it('shows how many products the filters left, above the list', async () => {
    await open('/products?missing=photo');
    const counter = page.querySelector('[role=status]');
    expect(counter?.textContent?.trim()).toBe('Showing 1 of 3 products');
    const list = [...page.querySelectorAll('table')].find((t) => !t.closest('details'))!;
    expect(counter?.compareDocumentPosition(list)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    buttonByText(page, 'Clear filters').click();
    await harness.fixture.whenStable();
    expect(names()).toHaveLength(3);
    expect(page.querySelector('[role=status]')?.textContent?.trim()).toBe('3 products');
  });

  it('offers to clear filters when nothing matches', async () => {
    await open('/products?q=zzz');
    expect(page.textContent).toContain('No product matches');
    buttonByText(page, 'Clear filters').click();
    await harness.fixture.whenStable();
    expect(names()).toHaveLength(3);
  });

  it('teaches what to do when the catalog is empty', async () => {
    await open('/products', []);
    expect(page.textContent).toContain('The catalog is empty');
  });

  it('exports the listed products that lack data to Excel', async () => {
    files.download.mockClear();
    await open('/products?status=active');
    buttonByText(page, 'Export missing data').click();
    await vi.waitFor(() => expect(files.download).toHaveBeenCalled());
    const [blob, name] = files.download.mock.calls[0] as [Blob, string];
    expect(name).toMatch(/^Productos_datos_faltantes_\d{4}-\d{2}-\d{2}\.xlsx$/);
    const xml = new TextDecoder().decode(await blob.arrayBuffer());
    expect(xml).toContain('Guayaba en almíbar');
    expect(xml).not.toContain('Mango Pulp');
    expect(xml).not.toContain('Tamarindo');
  });

  it('cannot export when nothing listed lacks data', async () => {
    await open('/products?q=mango');
    expect(buttonByText(page, 'Export missing data').disabled).toBe(true);
  });

  describe('pages', () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      // With a code, so the QuickBooks codes task (and its own pages) stays out of the way.
      testProduct({
        id: `p${i + 1}`,
        ref: String(i + 1),
        code: `C${i + 1}`,
        description: `Item ${i + 1}`,
      }),
    );

    it('draws 25 rows a page and moves between pages', async () => {
      await open('/products', many);
      expect(rows()).toHaveLength(25);
      expect(page.textContent).toContain('1–25 of 60');
      expect(page.textContent).toContain('60 products');
      (page.querySelector('[aria-label="Page 3"]') as HTMLButtonElement).click();
      await harness.fixture.whenStable();
      expect(names()).toEqual(many.slice(50).map((p) => p.description));
      expect(TestBed.inject(Router).url).toBe('/products?page=3');
      expect(document.activeElement).toBe(page.querySelector('table'));
    });

    it('reads the page and size from the URL and changes the size', async () => {
      await open('/products?page=2&size=50', many);
      expect(names()).toEqual(many.slice(50).map((p) => p.description));
      const size = page.querySelector('nav select') as HTMLSelectElement;
      size.value = '25';
      size.dispatchEvent(new Event('change'));
      await harness.fixture.whenStable();
      // Row 51 stays in view: it is on page 3 of 25.
      expect(TestBed.inject(Router).url).toBe('/products?page=3');
      expect(rows()).toHaveLength(10);
    });

    it('goes back to the first page when a filter changes', async () => {
      await open('/products?page=2', many);
      const input = page.querySelector('input[type=search]') as HTMLInputElement;
      input.value = 'item';
      input.dispatchEvent(new Event('input'));
      await harness.fixture.whenStable();
      expect(TestBed.inject(Router).url).toBe('/products?q=item');
      expect(names()[0]).toBe('Item 1');
    });

    it('hides the pages when everything fits on one', async () => {
      await open('/products');
      expect(page.querySelector('nav')).toBeNull();
    });

    it('exports every product that lacks data, not just the page', async () => {
      files.download.mockClear();
      await open('/products', many);
      buttonByText(page, 'Export missing data').click();
      await vi.waitFor(() => expect(files.download).toHaveBeenCalled());
      const [blob] = files.download.mock.calls[0] as [Blob, string];
      const xml = new TextDecoder().decode(await blob.arrayBuffer());
      expect(xml).toContain('Item 60');
    });
  });

  it("loads the gross weights from the supplier's list after showing the changes", async () => {
    await open('/products', [
      testProduct({ ...mango, boxWeight: 0 }),
      testProduct({ ...guava, boxWeight: 31.5 }),
    ]);
    expect(page.textContent).toContain('1 product does not have the list');
    const change = page
      .querySelector('[aria-labelledby=supplier-weights-title] details li')!
      .textContent!.replace(/\s+/g, ' ');
    expect(change).toContain('no weight → 13 lb');
    expect(change).toContain('(208 oz · 5.9 kg · 5,896.7 g)');
    expect(page.textContent).toContain('SAZON COMPLETO');
    expect(page.textContent).toContain('Not clear which product it is');
    buttonByText(page, 'Load 1 weight').click();
    await harness.fixture.whenStable();
    expect(products.setBoxWeights).toHaveBeenCalledWith([{ id: 'mango', lb: 13 }]);
  });
  describe('categories', () => {
    const cookie = testProduct({
      id: 'cookie',
      ref: '18',
      description: 'Marie',
      category: 'Galletas',
    });
    const juice = testProduct({
      id: 'juice',
      ref: '12',
      description: 'Mango Nectar',
      category: 'Bebidas',
    });
    const plain = testProduct({ id: 'plain', ref: '200', description: 'Sin nada' });

    it('filters by category with the counts, and keeps it in the URL', async () => {
      await open('/products', [cookie, juice, plain]);
      const select = page.querySelector('#product-category') as HTMLSelectElement;
      const options = [...select.options].map((o) => o.textContent!.trim());
      expect(options).toContain('Galletas (1)');
      expect(options).toContain('Despensa (0)');
      expect(options.at(-1)).toBe('No category (1)');
      select.value = 'Galletas';
      select.dispatchEvent(new Event('change'));
      await harness.fixture.whenStable();
      expect(names()).toEqual(['Marie']);
      expect(TestBed.inject(Router).url).toBe('/products?category=Galletas');
      expect(rows()[0].textContent).toContain('Galletas');
    });

    it('lists the products without a category from the URL', async () => {
      await open('/products?category=none', [cookie, juice, plain]);
      expect(names()).toEqual(['Sin nada']);
    });

    it('offers the categories as chips for phones', async () => {
      await open('/products', [cookie, juice, plain]);
      const chips = [...page.querySelectorAll<HTMLInputElement>('[name=product-category-chip]')];
      expect(chips[0].checked).toBe(true);
      chips.find((c) => c.value === 'Bebidas')!.click();
      await harness.fixture.whenStable();
      expect(names()).toEqual(['Mango Nectar']);
    });

    it('loads the suggested categories after showing them, leaving the others alone', async () => {
      await open('/products', [
        testProduct({ id: 'a', ref: '01', description: 'Chicoticos' }),
        testProduct({ id: 'b', ref: '7', description: 'Condensed' }),
        testProduct({ id: 'c', ref: '18', description: 'Marie', category: 'Otra' }),
        testProduct({ id: 'd', ref: '500', description: 'Nuevo' }),
      ]);
      const card = page.querySelector('[aria-labelledby=categories-title]')!;
      expect(card.textContent).toContain('2 products without a category');
      const listed = card.querySelector('details li')!.textContent!.replace(/\s+/g, ' ');
      expect(listed).toContain('01 · Chicoticos');
      expect(listed).toContain('Snacks y chips');
      buttonByText(page, 'Load 2 categories').click();
      await harness.fixture.whenStable();
      expect(products.setCategories).toHaveBeenCalledWith([
        { id: 'a', category: 'Snacks y chips' },
        { id: 'b', category: 'Lácteos' },
      ]);
    });
  });

  it('confirms the UPCs still marked "por confirmar", leaving out a UPC that does not add up', async () => {
    await open('/products', [
      testProduct({
        id: 'mango',
        ref: '72',
        description: 'Coconut Mango',
        upc: '8935374801675',
        notes: 'MANGO\nUPC POR CONFIRMAR: 5 CODES',
      }),
      testProduct({
        id: 'berry',
        ref: '77',
        description: 'Coconut Strawberry',
        upc: '895374804119',
        notes: 'UPC POR CONFIRMAR: 5 CODES',
      }),
      testProduct({ id: 'none', ref: '73', description: 'No UPC', notes: 'UPC por confirmar' }),
      testProduct({ id: 'ok', ref: '1', description: 'Done', upc: '8935374801682' }),
    ]);
    const card = page.querySelector('[aria-labelledby=upc-confirm-title]')!;
    expect(card.textContent).toContain('2 products already have a UPC');
    expect(card.textContent).toContain('1 UPC looks like it has a digit too many');
    expect(card.textContent).toContain('77 · Coconut Strawberry');
    buttonByText(page, 'Confirm 1 UPC').click();
    await harness.fixture.whenStable();
    expect(products.setNotes).toHaveBeenCalledWith([{ id: 'mango', notes: 'MANGO' }]);
  });

  describe('QuickBooks codes', () => {
    const radio = (name: string) =>
      [...page.querySelectorAll<HTMLLabelElement>('[aria-labelledby=qb-codes-title] label')]
        .find((l) => l.textContent!.replace(/\s+/g, ' ').includes(name))!
        .querySelector('input')!;
    const tab = (name: string) => {
      radio(name).click();
      harness.fixture.detectChanges();
    };

    beforeEach(() => localStorage.removeItem('nezka.qbCodes.skipped'));

    it('loads the sure codes, the ones picked, and remembers the ones left without a code', async () => {
      await open(
        '/products',
        [
          testProduct({ id: 'a', ref: '01', description: 'Chicoticos' }),
          testProduct({ id: 'b', ref: '05', description: 'Cassava' }),
          testProduct({ id: 'c', ref: '22', description: 'Limón' }),
          testProduct({ id: 'd', ref: '02', description: 'Plantain', code: 'MINE' }),
        ],
        [
          testProduce({ id: 'leek', name: 'Leek', unit: 'case' }),
          testProduce({ id: 'basil', name: 'Basil', unit: '', code: 'BS' }),
        ],
      );
      await harness.fixture.whenStable();
      harness.fixture.detectChanges();
      const card = page.querySelector('[aria-labelledby=qb-codes-title]')!;
      expect(card.textContent).toContain('NCHTJ');
      expect(card.textContent).not.toContain('Plantain');

      tab('To decide');
      expect(card.textContent).toContain('QuickBooks has more than one code for this product.');
      radio('NKYK').click();
      const noCode = [...card.querySelectorAll('fieldset')].at(-1)!;
      noCode.querySelectorAll('input')[noCode.querySelectorAll('input').length - 1].click();
      harness.fixture.detectChanges();

      tab('Produce');
      await harness.fixture.whenStable();
      harness.fixture.detectChanges();
      expect(card.textContent).toContain('LEEK');
      radio('LKB').click();
      harness.fixture.detectChanges();

      buttonByText(page, 'Load 3 codes').click();
      await harness.fixture.whenStable();
      expect(products.setCodes).toHaveBeenCalledWith([
        { id: 'a', code: 'NCHTJ' },
        { id: 'b', code: 'NKYK' },
      ]);
      expect(produce.setCodes).toHaveBeenCalledWith([{ id: 'leek', code: 'LKB' }]);
      expect(JSON.parse(localStorage.getItem('nezka.qbCodes.skipped')!)).toEqual(['c']);
    });

    it('finds a product by its code', async () => {
      await open('/products?q=nchtj', [
        testProduct({ id: 'a', ref: '01', description: 'Chicoticos', code: 'NCHTJ' }),
        testProduct({ id: 'b', ref: '02', description: 'Plantain' }),
      ]);
      expect(names()).toEqual(['Chicoticos']);
      expect(rows()[0].textContent).toContain('Code NCHTJ');
    });
  });
});

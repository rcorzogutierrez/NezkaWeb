import {
  type ProductCostsServiceMock,
  createProductCostsServiceMock,
  provideProductCostsServiceMock,
} from '../../../testing/product-costs-service.mock';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FirebaseError } from 'firebase/app';
import { vi } from 'vitest';
import {
  createAuthServiceMock,
  provideAuthServiceMock,
  testUser,
} from '../../../testing/auth-service.mock';
import { buttonByText, inputByLabel, submit, type } from '../../../testing/dom';
import {
  type ProductsServiceMock,
  createProductsServiceMock,
  provideProductsServiceMock,
  testProduct,
} from '../../../testing/products-service.mock';
import { useLanguage } from '../../../testing/setup';
import { NoticeService } from '../../shared/ui/notice.service';
import { ProductForm } from './product-form';

const mango = testProduct({
  id: 'mango',
  ref: '12',
  description: 'Mango Pulp',
  upc: '012345678905',
  pricePerBox: 24,
  photoPath: 'products/mango/a.webp',
  photoUrl: 'https://example.test/a.webp',
});

const coconut = testProduct({
  id: 'coconut',
  ref: '73',
  description: 'Coconut Milk Drink',
  upc: '8935374801682',
  notes: 'COCONUT FLAVOR\nUPC POR CONFIRMAR: 5 CODES FOR 6 FLAVORS',
});

/** A browser that can decode pictures: jsdom has no createImageBitmap or canvas. */
function fakeImageSupport() {
  vi.stubGlobal('createImageBitmap', async () => ({
    width: 1200,
    height: 800,
    close: () => undefined,
  }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillRect: () => undefined,
    drawImage: () => undefined,
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) =>
    done(new Blob(['webp'], { type: 'image/webp' })),
  );
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
}

describe('ProductForm', () => {
  let products: ProductsServiceMock;
  let costs: ProductCostsServiceMock;
  let harness: RouterTestingHarness;
  let page: HTMLElement;

  async function open(url: string, role: 'admin' | 'user' = 'user') {
    products = createProductsServiceMock([mango, coconut]);
    costs = createProductCostsServiceMock({ mango: 10 });
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'products/new', component: ProductForm },
            { path: 'products/:id', component: ProductForm },
            { path: 'products', children: [] },
          ],
          withComponentInputBinding(),
        ),
        provideProductsServiceMock(products),
        provideProductCostsServiceMock(costs),
        provideAuthServiceMock(createAuthServiceMock(testUser({ role }))),
      ],
    });
    useLanguage('en');
    harness = await RouterTestingHarness.create(url);
    await harness.fixture.whenStable();
    page = harness.routeNativeElement as HTMLElement;
  }

  async function send() {
    submit(page);
    await harness.fixture.whenStable();
  }

  async function choose(file: File) {
    const input = page.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    await harness.fixture.whenStable();
    await new Promise((r) => setTimeout(r));
    harness.fixture.detectChanges();
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('creates a product with a typed price and goes back with a notice', async () => {
    await open('/products/new');
    type(page, 'Ref.', 'NZ-301');
    type(page, 'Description', 'Guava Paste');
    type(page, 'Price per case', '$1,250.5');
    await send();
    expect(products.save).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({
        ref: 'NZ-301',
        description: 'Guava Paste',
        pricePerBox: 1250.5,
        active: true,
      }),
      { kind: 'keep' },
      undefined,
      { back: { kind: 'keep' }, case: { kind: 'keep' } },
    );
    expect(TestBed.inject(Router).url).toBe('/products');
    expect(TestBed.inject(NoticeService).take()?.text()).toBe('Guava Paste was saved.');
  });

  it('keeps the website section closed until opened, and saves its texts and allergens', async () => {
    await open('/products/mango');
    const toggle = page.querySelector('[aria-controls="web-fields"]') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.textContent).toContain('Description: missing');
    expect(page.querySelector('#product-webDescriptionEs')).toBeNull();

    toggle.click();
    await harness.fixture.whenStable();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const es = page.querySelector('#product-webDescriptionEs') as HTMLTextAreaElement;
    es.value = 'Pulpa de mango.';
    es.dispatchEvent(new Event('input', { bubbles: true }));
    const ingredients = page.querySelector('#product-ingredients') as HTMLTextAreaElement;
    ingredients.value = 'Mango, azúcar.';
    ingredients.dispatchEvent(new Event('input', { bubbles: true }));
    buttonByText(page, 'Soy').click();
    buttonByText(page, 'Milk').click();
    await harness.fixture.whenStable();
    expect(buttonByText(page, 'Milk').getAttribute('aria-pressed')).toBe('true');
    buttonByText(page, 'Soy').click();
    await send();
    expect(products.save).toHaveBeenCalledWith(
      'mango',
      expect.objectContaining({
        webDescriptionEs: 'Pulpa de mango.',
        ingredients: 'Mango, azúcar.',
        allergens: ['milk'],
      }),
      { kind: 'keep' },
      mango,
      { back: { kind: 'keep' }, case: { kind: 'keep' } },
    );
  });

  it('adds an extra photo (case) that is saved with the product', async () => {
    fakeImageSupport();
    await open('/products/mango');
    const input = page.querySelector('#product-photo-case') as HTMLInputElement;
    Object.defineProperty(input, 'files', {
      value: [new File(['x'], 'case.jpg', { type: 'image/jpeg' })],
      configurable: true,
    });
    input.dispatchEvent(new Event('change'));
    await harness.fixture.whenStable();
    await new Promise((r) => setTimeout(r));
    harness.fixture.detectChanges();
    expect(page.querySelector('img[alt="Extra photo: Case"]')).not.toBeNull();
    await send();
    expect(products.save).toHaveBeenCalledWith(
      'mango',
      expect.anything(),
      { kind: 'keep' },
      mango,
      { back: { kind: 'keep' }, case: { kind: 'replace', file: expect.any(Blob) } },
    );
  });

  it('marks the required fields and saves with Ctrl S', async () => {
    await open('/products/new');
    const marked = [...page.querySelectorAll('label.marked')].map((l) => l.textContent?.trim());
    expect(marked).toEqual(['Description', 'Ref.']);
    type(page, 'Ref.', 'NZ-302');
    type(page, 'Description', 'Guava Jam');
    inputByLabel(page, 'Pack').dispatchEvent(
      new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }),
    );
    await harness.fixture.whenStable();
    expect(products.save).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ ref: 'NZ-302', description: 'Guava Jam' }),
      { kind: 'keep' },
      undefined,
      { back: { kind: 'keep' }, case: { kind: 'keep' } },
    );
  });

  it('picks a category from the list or types a new one', async () => {
    await open('/products/new');
    type(page, 'Ref.', '500');
    type(page, 'Description', 'Frozen Yuca');
    const select = page.querySelector('#product-category') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent!.trim())).toEqual(
      expect.arrayContaining(['No category', 'Galletas', '+ New category…']),
    );
    select.value = select.options[select.options.length - 1].value;
    select.dispatchEvent(new Event('change'));
    await harness.fixture.whenStable();
    expect(document.activeElement).toBe(inputByLabel(page, 'Category'));
    type(page, 'Category', '  congelados ');
    await send();
    expect(products.save).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ category: 'congelados' }),
      { kind: 'keep' },
      undefined,
      { back: { kind: 'keep' }, case: { kind: 'keep' } },
    );
  });

  it('saves an approved category with its own spelling', async () => {
    await open('/products/mango');
    const select = page.querySelector('#product-category') as HTMLSelectElement;
    select.value = 'Lácteos';
    select.dispatchEvent(new Event('change'));
    await send();
    expect(products.save).toHaveBeenCalledWith(
      'mango',
      expect.objectContaining({ category: 'Lácteos' }),
      { kind: 'keep' },
      expect.anything(),
      { back: { kind: 'keep' }, case: { kind: 'keep' } },
    );
  });

  it('leaves the reference empty for the person to type the supplier one', async () => {
    await open('/products/new');
    await harness.fixture.whenStable();
    expect(inputByLabel(page, 'Ref.').value).toBe('');
    expect(products.list).not.toHaveBeenCalled();
    expect(page.textContent).toContain("The supplier's (Nezka).");
  });

  it('requires a description and a valid price', async () => {
    await open('/products/new');
    type(page, 'Price per case', '12,5,0');
    await send();
    expect(products.save).not.toHaveBeenCalled();
    expect(inputByLabel(page, 'Ref.').getAttribute('aria-invalid')).toBe('true');
    expect(page.textContent).toContain('This field is required.');
    expect(page.textContent).toContain('Enter a valid price, for example 24.00.');
  });

  it('warns about a repeated UPC and saves on the second try', async () => {
    await open('/products/new');
    products.duplicates.mockResolvedValue({ ref: null, upc: mango });
    type(page, 'Ref.', '40');
    type(page, 'Description', 'Mango Pulp 2');
    await send();
    expect(products.save).not.toHaveBeenCalled();
    expect(page.textContent).toContain('“Mango Pulp” already has that UPC.');
    buttonByText(page, 'Save anyway');
    await send();
    expect(products.save).toHaveBeenCalledTimes(1);
  });

  describe('when the reference of a new product already exists', () => {
    let dialog: HTMLDialogElement;

    async function enterRepeated() {
      await open('/products/new');
      products.duplicates.mockResolvedValue({ ref: mango, upc: null });
      dialog = page.querySelector('dialog[aria-labelledby="compare-title"]') as HTMLDialogElement;
      dialog.showModal = function () {
        this.open = true;
      };
      dialog.close = function () {
        this.open = false;
      };
      type(page, 'Ref.', '12');
      type(page, 'Description', 'Mango Pulp 400 g');
      type(page, 'Price per case', '30');
      await send();
      harness.fixture.detectChanges();
    }

    it('compares both side by side instead of saving', async () => {
      await enterRepeated();
      expect(products.save).not.toHaveBeenCalled();
      expect(dialog.open).toBe(true);
      expect(dialog.textContent).toContain('Ref. 12 already exists');
      const rows = [...dialog.querySelectorAll('tbody tr')].map((r) =>
        [...r.children].map((c) => c.textContent?.replace(/\s+/g, ' ').trim()),
      );
      expect(rows).toContainEqual(['Description', 'Mango Pulp', 'Mango Pulp 400 g Changes']);
      expect(rows).toContainEqual(['UPC', '012345678905', 'Empty: the saved value stays']);
      expect(rows).toContainEqual(['Price per case', '$24.00', '$30.00 Changes']);
      expect(rows).toContainEqual(['Photo', '', 'No new photo: the saved one stays']);
      expect(dialog.querySelector('img')?.getAttribute('src')).toBe(mango.photoUrl);
    });

    it('replaces the saved product under its own id, keeping what was left empty', async () => {
      await enterRepeated();
      buttonByText(dialog, 'Replace with the new one').click();
      await harness.fixture.whenStable();
      expect(products.save).toHaveBeenCalledWith(
        'mango',
        expect.objectContaining({
          ref: '12',
          description: 'Mango Pulp 400 g',
          upc: '012345678905',
          pricePerBox: 30,
        }),
        { kind: 'keep' },
        mango,
        { back: { kind: 'keep' }, case: { kind: 'keep' } },
      );
      expect(TestBed.inject(Router).url).toBe('/products');
      expect(TestBed.inject(NoticeService).take()?.text()).toBe(
        'The product was replaced with the new details: Mango Pulp 400 g.',
      );
    });

    it('keeps the saved product and drops the new one', async () => {
      await enterRepeated();
      buttonByText(dialog, 'Keep the saved one').click();
      await harness.fixture.whenStable();
      expect(products.save).not.toHaveBeenCalled();
      expect(TestBed.inject(Router).url).toBe('/products');
      expect(TestBed.inject(NoticeService).take()?.text()).toBe(
        'Mango Pulp was kept as it was. The new one was not saved.',
      );
    });

    it('goes back to the reference to type another', async () => {
      await enterRepeated();
      buttonByText(dialog, "Change the new one's Ref.").click();
      harness.fixture.detectChanges();
      expect(dialog.open).toBe(false);
      expect(document.activeElement).toBe(inputByLabel(page, 'Ref.'));
      products.duplicates.mockResolvedValue({ ref: null, upc: null });
      type(page, 'Ref.', '41');
      await send();
      expect(products.save).toHaveBeenCalledWith(
        undefined,
        expect.objectContaining({ ref: '41' }),
        { kind: 'keep' },
        undefined,
        { back: { kind: 'keep' }, case: { kind: 'keep' } },
      );
    });
  });

  it('never saves an edit that takes the reference of another product', async () => {
    await open('/products/mango');
    products.duplicates.mockResolvedValue({
      ref: testProduct({ id: 'b', ref: '13', description: 'Guava' }),
      upc: null,
    });
    type(page, 'Ref.', '13');
    await send();
    await send();
    expect(products.save).not.toHaveBeenCalled();
    expect(page.textContent).toContain('Reference 13 is already used by “Guava”.');
    expect(page.textContent).toContain('Each reference belongs to one product only.');
    expect(page.textContent).not.toContain('Save anyway');
  });

  it('works out the price per unit from case price and pack, unless typed by hand', async () => {
    await open('/products/new');
    type(page, 'Ref.', '50');
    type(page, 'Description', 'Guava Paste');
    type(page, 'Price per case', '21');
    type(page, 'Pack', '24');
    await harness.fixture.whenStable();
    expect(inputByLabel(page, 'Price per unit').value).toBe('0.88');
    expect(page.textContent).toContain('Automatic: case ÷ 24.');

    type(page, 'Price per unit', '1.10');
    type(page, 'Pack', '12');
    await harness.fixture.whenStable();
    expect(inputByLabel(page, 'Price per unit').value).toBe('1.10');
    buttonByText(page, 'Back to automatic ($1.75, case ÷ 12)').click();
    await harness.fixture.whenStable();
    expect(inputByLabel(page, 'Price per unit').value).toBe('1.75');

    await send();
    // Automatic is stored as 0, so it keeps following the price and the pack.
    expect(products.save).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ pricePerBox: 21, pricePerUnit: 0 }),
      { kind: 'keep' },
      undefined,
      { back: { kind: 'keep' }, case: { kind: 'keep' } },
    );
  });

  it('takes the gross weight per case in the unit picked and shows the others', async () => {
    await open('/products/new');
    type(page, 'Ref.', '52');
    type(page, 'Description', 'Plantain Chips');
    type(page, 'Size', '28');
    type(page, 'Pack', '6');
    await harness.fixture.whenStable();
    expect(page.textContent).not.toContain('size × pack');

    type(page, 'Gross weight per case', '12');
    const unit = page.querySelector<HTMLSelectElement>('#product-weight-unit')!;
    unit.value = 'kg';
    unit.dispatchEvent(new Event('input'));
    unit.dispatchEvent(new Event('change'));
    harness.detectChanges();
    await harness.fixture.whenStable();
    expect(page.textContent).toContain('= 26.46 lb · 423.29 oz · 12,000 g');

    await send();
    expect(products.save).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ boxWeight: 12, boxWeightUnit: 'kg' }),
      { kind: 'keep' },
      undefined,
      { back: { kind: 'keep' }, case: { kind: 'keep' } },
    );
  });

  it('takes the size as a number and a unit, and shows the other units', async () => {
    await open('/products/new');
    type(page, 'Ref.', '60');
    type(page, 'Description', 'Wafer');
    type(page, 'Size', '3.52');
    await harness.fixture.whenStable();
    expect(page.textContent).toContain('= 99.79 g · 0.22 lb');
    expect(page.textContent).toContain('≈ 104.1 ml if it is a liquid');

    type(page, 'Size', '3.52OZ');
    await harness.fixture.whenStable();
    expect(page.textContent).toContain('Type a number, for example 3.52');

    type(page, 'Size', '100');
    const unit = page.querySelector<HTMLSelectElement>('#product-size-unit')!;
    unit.value = 'g';
    unit.dispatchEvent(new Event('input'));
    unit.dispatchEvent(new Event('change'));
    harness.detectChanges();
    expect(page.textContent).not.toContain('if it is a liquid');
    await send();
    expect(products.save).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ size: '100 g', sizeValue: 100, sizeUnit: 'g' }),
      { kind: 'keep' },
      undefined,
      { back: { kind: 'keep' }, case: { kind: 'keep' } },
    );
  });

  it('keeps a measure as text', async () => {
    await open('/products/new');
    type(page, 'Ref.', '51');
    type(page, 'Description', 'Bags');
    const unit = page.querySelector<HTMLSelectElement>('#product-size-unit')!;
    unit.value = 'text';
    unit.dispatchEvent(new Event('input'));
    unit.dispatchEvent(new Event('change'));
    type(page, 'Size', '11.5X6.5X21');
    await send();
    expect(products.save).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ size: '11.5X6.5X21', sizeValue: 0, sizeUnit: 'text' }),
      { kind: 'keep' },
      undefined,
      { back: { kind: 'keep' }, case: { kind: 'keep' } },
    );
  });

  it('keeps a price per unit typed by hand', async () => {
    await open('/products/new');
    type(page, 'Ref.', '51');
    type(page, 'Description', 'Guava Paste');
    type(page, 'Price per unit', '0.95');
    await send();
    expect(products.save).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ pricePerUnit: 0.95 }),
      { kind: 'keep' },
      undefined,
      { back: { kind: 'keep' }, case: { kind: 'keep' } },
    );
  });

  it('loads a product with its photo and saves changes', async () => {
    await open('/products/mango');
    expect(page.querySelector('h1')?.textContent?.trim()).toBe('Mango Pulp');
    expect(inputByLabel(page, 'Price per case').value).toBe('24.00');
    expect(page.querySelector('form img')?.getAttribute('src')).toBe(mango.photoUrl);
    type(page, 'Pack', '12');
    await send();
    expect(products.save).toHaveBeenCalledWith(
      'mango',
      expect.objectContaining({ pack: '12', pricePerBox: 24 }),
      { kind: 'keep' },
      mango,
      { back: { kind: 'keep' }, case: { kind: 'keep' } },
    );
  });

  it('confirms a UPC that was to be confirmed when the product is saved with it', async () => {
    await open('/products/coconut');
    expect(page.textContent).toContain('Saving with the UPC filled in confirms it.');
    await send();
    expect(products.save).toHaveBeenCalledWith(
      'coconut',
      expect.objectContaining({ upc: '8935374801682', notes: 'COCONUT FLAVOR' }),
      { kind: 'keep' },
      coconut,
      { back: { kind: 'keep' }, case: { kind: 'keep' } },
    );
  });

  it('keeps the reminder while the UPC is empty', async () => {
    await open('/products/coconut');
    type(page, 'UPC', '');
    harness.fixture.detectChanges();
    expect(page.textContent).not.toContain('Saving with the UPC filled in confirms it.');
    await send();
    expect(products.save).toHaveBeenCalledWith(
      'coconut',
      expect.objectContaining({ upc: '', notes: coconut.notes }),
      { kind: 'keep' },
      coconut,
      { back: { kind: 'keep' }, case: { kind: 'keep' } },
    );
  });

  it('shows the photo large on click and closes it from the X or the backdrop', async () => {
    await open('/products/mango');
    const dialog = page.querySelector(
      'dialog[aria-label="Photo of Mango Pulp"]',
    ) as HTMLDialogElement;
    dialog.showModal = function () {
      this.open = true;
    };
    dialog.close = function () {
      this.open = false;
    };
    (page.querySelector('button[aria-label="View the photo larger"]') as HTMLButtonElement).click();
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector('img')?.getAttribute('src')).toBe(mango.photoUrl);
    (dialog.querySelector('button[aria-label="Close the photo"]') as HTMLButtonElement).click();
    expect(dialog.open).toBe(false);
    dialog.showModal();
    dialog.dispatchEvent(new MouseEvent('click'));
    expect(dialog.open).toBe(false);
  });

  it('replaces the photo with a resized WebP', async () => {
    fakeImageSupport();
    await open('/products/mango');
    await choose(new File(['jpeg'], 'mango.jpg', { type: 'image/jpeg' }));
    expect(page.querySelector('form img')?.getAttribute('src')).toBe('blob:preview');
    await send();
    const change = products.save.mock.calls[0][2];
    if (change.kind !== 'replace') throw new Error('expected a new photo');
    expect(change.kind).toBe('replace');
    expect(change.file.type).toBe('image/webp');
  });

  it('rejects a file that is not a picture', async () => {
    await open('/products/new');
    await choose(new File(['%PDF'], 'invoice.pdf', { type: 'application/pdf' }));
    expect(page.textContent).toContain('That file is not an image that can be opened.');
  });

  it('removes the photo', async () => {
    await open('/products/mango');
    buttonByText(page, 'Remove photo').click();
    harness.fixture.detectChanges();
    expect(page.querySelector('form img')).toBeNull();
    await send();
    expect(products.save.mock.calls[0][2]).toEqual({ kind: 'remove' });
  });

  it('says so when the product does not exist', async () => {
    await open('/products/nada');
    expect(page.textContent).toContain('That product does not exist or was deleted.');
  });

  it('shows the save error', async () => {
    await open('/products/mango');
    products.save.mockRejectedValue(new FirebaseError('permission-denied', 'x'));
    await send();
    expect(page.textContent).toContain('You do not have permission to do this.');
  });

  describe('private cost', () => {
    const costInput = () =>
      [...page.querySelectorAll('label')]
        .find((l) => l.textContent?.trim().startsWith('Cost per box'))
        ?.parentElement?.querySelector('input') ?? null;

    it('is not shown to other users, and nothing reads or writes it', async () => {
      await open('/products/mango');
      expect(costInput()).toBeNull();
      expect(page.textContent).not.toContain('Private');
      await send();
      expect(costs.set).not.toHaveBeenCalled();
    });

    it('administrators type it on a new product; it is saved apart, never in the product', async () => {
      await open('/products/new', 'admin');
      expect(page.textContent).toContain('Customers never see it.');
      type(page, 'Ref.', 'NZ-301');
      type(page, 'Description', 'Guava Paste');
      const input = costInput()!;
      input.value = '$12.40';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await send();
      const data = products.save.mock.calls[0][1];
      expect(Object.keys(data)).not.toContain('cost');
      expect(JSON.stringify(data)).not.toContain('12.4');
      expect(costs.set).toHaveBeenCalledWith('new-id', 12.4);
    });

    it('loads the saved cost and writes nothing when it did not change', async () => {
      await open('/products/mango', 'admin');
      expect(costInput()!.value).toBe('10.00');
      await send();
      expect(costs.set).not.toHaveBeenCalled();
    });

    it('removes the cost when it is emptied', async () => {
      await open('/products/mango', 'admin');
      const input = costInput()!;
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await send();
      expect(costs.set).toHaveBeenCalledWith('mango', 0);
    });

    it('warns, without blocking the save, when the cost is above the price per case', async () => {
      await open('/products/mango', 'admin');
      const input = costInput()!;
      input.value = '26.50';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await harness.fixture.whenStable();
      expect(page.textContent).toContain('Above the price: you lose $2.50.');
      expect(input.getAttribute('aria-describedby')).toContain('cost-loss');
      input.value = '20';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await harness.fixture.whenStable();
      expect(page.textContent).not.toContain('you lose');
      input.value = '30';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await send();
      expect(costs.set).toHaveBeenCalledWith('mango', 30);
    });

    it('rejects a cost that is not a price', async () => {
      await open('/products/mango', 'admin');
      const input = costInput()!;
      input.value = 'abc';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('blur'));
      await send();
      expect(products.save).not.toHaveBeenCalled();
      expect(costs.set).not.toHaveBeenCalled();
    });
  });

  it('only administrators can delete, after confirming', async () => {
    await open('/products/mango');
    expect(page.textContent).not.toContain('Delete product');
    TestBed.resetTestingModule();
    await open('/products/mango', 'admin');
    const dialog = page.querySelector('dialog') as HTMLDialogElement;
    dialog.showModal = function () {
      this.open = true;
    };
    dialog.close = function () {
      this.open = false;
    };
    buttonByText(page, 'Delete product').click();
    buttonByText(dialog, 'Delete').click();
    await harness.fixture.whenStable();
    expect(products.remove).toHaveBeenCalledWith(mango);
    expect(TestBed.inject(Router).url).toBe('/products');
  });
});

import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { vi } from 'vitest';
import { buttonByText } from '../../../testing/dom';
import {
  type ProduceServiceMock,
  createProduceServiceMock,
  provideProduceServiceMock,
  testProduce,
} from '../../../testing/produce-service.mock';
import { useLanguage } from '../../../testing/setup';
import {
  createInventoryServiceMock,
  provideInventoryServiceMock,
  testMove,
} from '../../../testing/inventory-service.mock';
import { todayIso } from '../../core/estimates/estimate';
import { PdfService } from '../../core/pdf/pdf.service';
import { LABELED_PHOTO } from '../../core/produce/share-photo';
import { SHARE_PHOTO_STORE, type SharePhotoStore } from '../../core/produce/share-photo-store';
import { ProduceService } from '../../core/produce/produce.service';
import { PriceListPage } from './price-list-page';

describe('PriceListPage', () => {
  const pdf = {
    priceList: vi.fn(async () => new Blob(['%PDF'])),
    download: vi.fn(),
    open: vi.fn(),
  };
  let harness: RouterTestingHarness;
  let page: HTMLElement;

  beforeEach(async () => {
    pdf.priceList.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [{ path: 'price-list', component: PriceListPage }],
          withComponentInputBinding(),
        ),
        provideProduceServiceMock(
          createProduceServiceMock([
            testProduce(),
            testProduce({ id: 'papaya', name: 'Papaya', category: 'fruits', price: null }),
            testProduce({ id: 'corn', name: 'Corn', price: 18, active: false }),
          ]),
        ),
        { provide: PdfService, useValue: pdf },
        {
          provide: LABELED_PHOTO,
          useValue: async (_file: Blob, _label: string, name: string) =>
            new File(['jpg'], name, { type: 'image/jpeg' }),
        },
        provideInventoryServiceMock(
          createInventoryServiceMock(
            [],
            [
              testMove({ produceId: 'leek', day: todayIso() }),
              testMove({ id: 'm2', produceId: 'fig', day: todayIso(), kind: 'sale', qty: -1 }),
            ],
          ),
        ),
      ],
    });
    useLanguage('en');
    harness = await RouterTestingHarness.create('/price-list');
    await settle();
    page = harness.routeNativeElement as HTMLElement;
  });

  async function settle() {
    harness.detectChanges();
    await harness.fixture.whenStable();
  }

  it('leaves out items without a price and items not for sale', async () => {
    expect(page.textContent).toContain('1 item on the list');
    expect(page.textContent).toContain('1 item without a price is left out.');
    buttonByText(page, 'Download PDF').click();
    await settle();
    const [items] = pdf.priceList.mock.calls[0] as unknown as [{ id: string }[]];
    expect(items.map((p) => p.id)).toEqual(['leek']);
    expect(pdf.download).toHaveBeenCalledWith(
      expect.any(File),
      expect.stringMatching(/^Price_List_Elpidio_Jr_\d{4}-\d{2}-\d{2}\.pdf$/),
    );
  });

  it('includes items without a price when asked, shown as Call', async () => {
    const box = [...page.querySelectorAll('label')]
      .find((l) => l.textContent?.includes('Include items without a price'))!
      .querySelector('input')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await settle();
    expect(page.textContent).toContain('2 items on the list');
    expect(page.textContent).toContain('Call');
  });

  it('pages the preview but puts every item in the PDF', async () => {
    (TestBed.inject(ProduceService) as unknown as ProduceServiceMock).items.set(
      Array.from({ length: 30 }, (_, i) =>
        testProduce({ id: `p${i + 1}`, name: `Item ${String(i + 1).padStart(2, '0')}` }),
      ),
    );
    await settle();
    expect(page.querySelectorAll('[aria-labelledby=list-preview] ul.divide-y li')).toHaveLength(25);
    expect(page.textContent).toContain('1–25 of 30');
    buttonByText(page, 'Download PDF').click();
    await settle();
    const [items] = pdf.priceList.mock.calls[0] as unknown as [{ id: string }[]];
    expect(items).toHaveLength(30);
  });

  it('has no picture button and no buttons per message, only Share all and Copy all', () => {
    expect(page.textContent).not.toContain('Share picture');
    expect(page.textContent).not.toContain('Hide text');
    expect(page.textContent).not.toContain('Message 1 of');
    expect(page.querySelector('[aria-label^="Copy message"]')).toBeNull();
    expect(page.querySelector('[aria-label^="Share message"]')).toBeNull();
  });

  it('shows the whole WhatsApp text and copies or shares it in one go', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    expect(page.textContent).toContain('*VEGETABLES*');

    buttonByText(page, 'Copy all').click();
    await settle();
    await settle();
    const all = String((writeText.mock.lastCall as unknown[] | undefined)?.[0]);
    expect(all).toContain('ELPIDIO JR. PRODUCE CO.');
    expect(all).toContain('\n\n🥦 *VEGETABLES*');
    expect(all).toContain('🧅 Leek case *$33.00*');
    expect(page.textContent).toContain('All copied');

    const share = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    buttonByText(page, 'Share all').click();
    await settle();
    expect(share).toHaveBeenLastCalledWith({
      text: expect.stringContaining('\n\n🥦 *VEGETABLES*'),
    });
    Reflect.deleteProperty(navigator, 'share');
  });

  it('keeps only what came in, as when opened from Inventory', async () => {
    (TestBed.inject(ProduceService) as unknown as ProduceServiceMock).items.set([
      testProduce(),
      testProduce({ id: 'fig', name: 'Fig', category: 'fruits', price: 20 }),
    ]);
    await harness.navigateByUrl('/price-list?arrived=today');
    await settle();
    await settle();
    page = harness.routeNativeElement as HTMLElement;
    expect(page.textContent).toContain('1 item on the list');
    expect(page.textContent).toContain('🚚 Just arrived');
    expect(page.textContent).not.toContain('Fig');

    buttonByText(page, 'Yesterday').click();
    await settle();
    await settle();
    expect(page.textContent).toContain('No goods were received on those days.');

    const all = [...page.querySelectorAll<HTMLInputElement>('input[name=which-items]')][0];
    all.checked = true;
    all.dispatchEvent(new Event('change'));
    await settle();
    expect(page.textContent).toContain('2 items on the list');
  });

  it('adds photos to an item, marks it in the text and shares them after it', async () => {
    const createObjectURL = vi.fn(() => 'blob:photo');
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const field = page.querySelector<HTMLInputElement>('input[aria-label="Add a photo of Leek"]')!;
    Object.defineProperty(field, 'files', {
      value: [new File(['x'], 'IMG_1.heic', { type: 'image/heic' })],
      configurable: true,
    });
    field.dispatchEvent(new Event('change'));
    await settle();
    await settle();
    expect(page.textContent).toContain('🧅 Leek case *$33.00* 📷');
    expect(page.textContent).toContain('📷 _Photos below_');
    expect(page.querySelector('input[aria-label="Leek: 1 photo. Add another"]')).not.toBeNull();

    const share = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    buttonByText(page, 'Share 1 photo').click();
    await settle();
    const [{ files }] = share.mock.lastCall as unknown as [{ files: File[] }];
    expect(files.map((f) => f.name)).toEqual(['Leek_1.jpg']);
    Reflect.deleteProperty(navigator, 'share');
    Reflect.deleteProperty(navigator, 'canShare');

    page.querySelector<HTMLButtonElement>('[aria-label="Remove the photo of Leek"]')!.click();
    await settle();
    expect(page.textContent).not.toContain('📷');
  });

  it('after the text, points to the photos as the next step', async () => {
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:photo'), revokeObjectURL: vi.fn() });
    const field = page.querySelector<HTMLInputElement>('input[aria-label="Add a photo of Leek"]')!;
    Object.defineProperty(field, 'files', {
      value: [new File(['x'], 'IMG_1.jpg', { type: 'image/jpeg' })],
      configurable: true,
    });
    field.dispatchEvent(new Event('change'));
    await settle();
    await settle();
    expect(page.textContent).toContain('After the text, to the same chat.');

    const share = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    buttonByText(page, 'Share text').click();
    await settle();
    await settle();
    expect(share).toHaveBeenCalledWith({ text: expect.stringContaining('Photos below') });
    expect(page.textContent).toContain('Done. You sent it.');
    expect(page.textContent).toContain('Now send the photos to the same chat.');
    expect(document.activeElement?.textContent).toContain('Share 1 photo');
    Reflect.deleteProperty(navigator, 'share');
  });
});

describe('PriceListPage after the phone reloaded the tab', () => {
  it('brings back the photos kept on the device and keeps step 2 next', async () => {
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:photo'), revokeObjectURL: vi.fn() });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'price-list', component: PriceListPage }]),
        provideProduceServiceMock(createProduceServiceMock([testProduce()])),
        provideInventoryServiceMock(createInventoryServiceMock([], [])),
        { provide: PdfService, useValue: {} },
        {
          provide: SHARE_PHOTO_STORE,
          useValue: {
            load: async () => [
              {
                key: 7,
                produceId: 'leek',
                name: 'Leek',
                file: new File(['jpg'], 'Leek_1.jpg', { type: 'image/jpeg' }),
              },
            ],
            put: async () => undefined,
            remove: async () => undefined,
            textSent: () => true,
            setTextSent: () => undefined,
          } satisfies SharePhotoStore,
        },
      ],
    });
    useLanguage('en');
    const harness = await RouterTestingHarness.create('/price-list');
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
    const page = harness.routeNativeElement as HTMLElement;
    expect(page.textContent).toContain('🧅 Leek case *$33.00* 📷');
    expect(page.textContent).toContain('Now send the photos to the same chat.');
    expect(buttonByText(page, 'Share 1 photo')).not.toBeNull();
  });
});

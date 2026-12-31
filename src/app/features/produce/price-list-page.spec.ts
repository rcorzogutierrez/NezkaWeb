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
import { PREPARE_PRODUCE_PHOTO } from '../../core/produce/produce-photos';
import { ProducePhotos } from '../../core/produce/produce-photos.service';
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
  let produce: ProduceServiceMock;

  beforeEach(async () => {
    pdf.priceList.mockClear();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [{ path: 'price-list', component: PriceListPage }],
          withComponentInputBinding(),
        ),
        provideProduceServiceMock(
          (produce = createProduceServiceMock([
            testProduce({ brands: ['Nova Fresh'] }),
            testProduce({ id: 'papaya', name: 'Papaya', category: 'fruits', price: null }),
            testProduce({ id: 'corn', name: 'Corn', price: 18, active: false }),
          ])),
        ),
        { provide: PdfService, useValue: pdf },
        {
          provide: PREPARE_PRODUCE_PHOTO,
          useValue: async (file: Blob) => ({
            hash: `h-${await file.text()}`,
            data: 'data:image/jpeg;base64,AA',
            thumb: 'data:image/jpeg;base64,AA',
          }),
        },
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

  it('shows the brands only when asked, in the text and the PDF', async () => {
    expect(page.textContent).not.toContain('Nova Fresh');
    const box = [...page.querySelectorAll('label')]
      .find((l) => l.textContent?.includes('Show the brands'))!
      .querySelector('input')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await settle();
    expect(page.textContent).toContain('Nova Fresh');
    buttonByText(page, 'Download PDF').click();
    await settle();
    expect((pdf.priceList.mock.calls[0] as unknown[])[2]).toBe(true);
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
    expect(page.textContent).toContain('No goods were received on those days');

    const all = [...page.querySelectorAll<HTMLInputElement>('input[name=which-items]')][0];
    all.checked = true;
    all.dispatchEvent(new Event('change'));
    await settle();
    expect(page.textContent).toContain('2 items on the list');
  });

  it('keeps a photo taken here with the item, marks it, and sends it with the text in one go', async () => {
    const field = page.querySelector<HTMLInputElement>('input[aria-label="Add a photo of Leek"]')!;
    Object.defineProperty(field, 'files', {
      value: [new File(['x'], 'IMG_1.jpg', { type: 'image/jpeg' })],
      configurable: true,
    });
    field.dispatchEvent(new Event('change'));
    for (let i = 0; i < 4; i++) await settle();
    expect(produce.addPhoto).toHaveBeenCalledWith('leek', expect.objectContaining({ hash: 'h-x' }));
    const send = page.querySelector<HTMLInputElement>(
      'input[aria-label="Send the photo of Leek"]',
    )!;
    expect(send.checked).toBe(true);
    expect(page.textContent).toContain('🧅 Leek case *$33.00* 📷');
    expect(page.textContent).not.toContain('Photos below');

    const share = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    buttonByText(page, 'Share list and 1 photo').click();
    await settle();
    const [{ files, text }] = share.mock.lastCall as unknown as [{ files: File[]; text: string }];
    expect(files.map((f) => f.name)).toEqual(['Leek_1.jpg']);
    expect(text).toContain('Leek case *$33.00* 📷');
    Reflect.deleteProperty(navigator, 'share');
    Reflect.deleteProperty(navigator, 'canShare');

    // WhatsApp pastes only the photo of a text+photo copy, so Copy takes the text alone; the
    // photos go with Share.
    const writeText = vi.fn(async () => undefined);
    const write = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText, write },
      configurable: true,
    });
    expect(page.textContent).not.toContain('Copy text and photo');
    buttonByText(page, 'Copy text').click();
    await settle();
    await settle();
    expect(write).not.toHaveBeenCalled();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Leek case *$33.00* 📷'));

    // The photo is copied on its own, as a PNG, for the keyboard's clipboard.
    class FakeItem {
      readonly types: string[];
      constructor(data: Record<string, Promise<Blob>>) {
        this.types = Object.keys(data);
        // This test browser can't draw the PNG; only what is copied matters here.
        for (const value of Object.values(data)) void Promise.resolve(value).catch(() => undefined);
      }
    }
    vi.stubGlobal('ClipboardItem', FakeItem);
    buttonByText(page, 'Copy photo').click();
    await settle();
    await settle();
    expect(page.textContent).toContain('Photo copied');
    const [[item]] = write.mock.lastCall as unknown as [[{ types: string[] }]];
    expect(item.types).toEqual(['image/png']);
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, 'clipboard');

    send.click();
    await settle();
    expect(page.textContent).not.toContain('📷');
    expect(buttonByText(page, 'Share all')).not.toBeNull();
  });

  it('does not keep the same picture twice', async () => {
    const pick = async () => {
      const field = page.querySelector<HTMLInputElement>('input[aria-label="Add a photo of Leek"]');
      if (!field) return false;
      Object.defineProperty(field, 'files', {
        value: [new File(['x'], 'IMG_1.jpg', { type: 'image/jpeg' })],
        configurable: true,
      });
      field.dispatchEvent(new Event('change'));
      for (let i = 0; i < 4; i++) await settle();
      return true;
    };
    await pick();
    const result = await TestBed.inject(ProducePhotos).add('leek', [
      new File(['x'], 'IMG_1 copy.jpg', { type: 'image/jpeg' }),
    ]);
    expect(result).toEqual(expect.objectContaining({ added: 0, duplicates: 1 }));
    expect(produce.items()?.find((p) => p.id === 'leek')?.photos).toHaveLength(1);
  });
});

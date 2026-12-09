import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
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
import { PdfService } from '../../core/pdf/pdf.service';
import { ProduceService } from '../../core/produce/produce.service';
import { PriceListPage } from './price-list-page';

describe('PriceListPage', () => {
  const pdf = {
    priceList: vi.fn(async () => new Blob(['%PDF'])),
    priceListImage: vi.fn(async () => new Blob(['PNG'])),
    download: vi.fn(),
    open: vi.fn(),
  };
  let harness: RouterTestingHarness;
  let page: HTMLElement;

  beforeEach(async () => {
    pdf.priceList.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'price-list', component: PriceListPage }]),
        provideProduceServiceMock(
          createProduceServiceMock([
            testProduce(),
            testProduce({ id: 'papaya', name: 'Papaya', category: 'fruits', price: null }),
            testProduce({ id: 'corn', name: 'Corn', price: 18, active: false }),
          ]),
        ),
        { provide: PdfService, useValue: pdf },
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

  it('makes the WhatsApp picture and downloads it where files cannot be shared', async () => {
    buttonByText(page, 'Share picture').click();
    await settle();
    await settle();
    expect(pdf.priceListImage).toHaveBeenCalled();
    expect(pdf.download).toHaveBeenCalledWith(
      expect.any(File),
      expect.stringMatching(/^Price_List_Elpidio_Jr_\d{4}-\d{2}-\d{2}\.png$/),
    );
  });

  it('shows the WhatsApp text in short messages, each with its copy button', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    buttonByText(page, 'Text for WhatsApp').click();
    await settle();
    expect(page.textContent).toContain('Message 1 of 2');
    expect(page.textContent).toContain('*VEGETABLES*');
    const copy = page.querySelector<HTMLButtonElement>('[aria-label="Copy message 2 of 2"]')!;
    copy.click();
    await settle();
    await settle();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('🧅 Leek case *$33.00*'));
    expect(copy.textContent).toContain('Copied');

    buttonByText(page, 'Copy all').click();
    await settle();
    await settle();
    const all = String((writeText.mock.lastCall as unknown[] | undefined)?.[0]);
    expect(all).toContain('ELPIDIO JR. PRODUCE CO.');
    expect(all).toContain('\n\n🥦 *VEGETABLES*');
    expect(page.textContent).toContain('All copied');

    const share = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    page.querySelector<HTMLButtonElement>('[aria-label="Share message 2 of 2"]')!.click();
    await settle();
    expect(share).toHaveBeenCalledWith({ text: expect.stringContaining('🧅 Leek case *$33.00*') });
    buttonByText(page, 'Share all').click();
    await settle();
    expect(share).toHaveBeenLastCalledWith({
      text: expect.stringContaining('\n\n🥦 *VEGETABLES*'),
    });
    Reflect.deleteProperty(navigator, 'share');
  });
});

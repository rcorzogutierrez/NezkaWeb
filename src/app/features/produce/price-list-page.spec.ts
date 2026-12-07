import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { vi } from 'vitest';
import { buttonByText } from '../../../testing/dom';
import {
  createProduceServiceMock,
  provideProduceServiceMock,
  testProduce,
} from '../../../testing/produce-service.mock';
import { useLanguage } from '../../../testing/setup';
import { PdfService } from '../../core/pdf/pdf.service';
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
});

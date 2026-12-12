import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { vi } from 'vitest';
import { buttonByText } from '../../../testing/dom';
import {
  type ProduceServiceMock,
  createProduceServiceMock,
  provideProduceServiceMock,
  testPriceChange,
} from '../../../testing/produce-service.mock';
import { useLanguage } from '../../../testing/setup';
import { PdfService } from '../../core/pdf/pdf.service';
import { PriceHistoryPage } from './price-history-page';

describe('PriceHistoryPage', () => {
  let harness: RouterTestingHarness;
  let page: HTMLElement;
  let produce: ProduceServiceMock;

  async function open() {
    produce = createProduceServiceMock(
      [],
      [
        testPriceChange(),
        testPriceChange({
          id: 'h2',
          produceId: 'tomato',
          name: 'Tomato',
          unit: '5x6',
          before: 26.5,
          after: 24,
          by: 'beto',
          byName: 'Beto',
        }),
        testPriceChange({
          id: 'h3',
          produceId: 'lime',
          name: 'Lime',
          category: 'fruits',
          before: null,
        }),
      ],
    );
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'price-history', component: PriceHistoryPage }]),
        provideProduceServiceMock(produce),
        { provide: PdfService, useValue: { download: vi.fn() } },
      ],
    });
    useLanguage('en');
    harness = await RouterTestingHarness.create('/price-history');
    await vi.waitFor(async () => {
      harness.detectChanges();
      await harness.fixture.whenStable();
      expect(harness.routeNativeElement?.querySelectorAll('tbody tr')).toHaveLength(3);
    });
    page = harness.routeNativeElement as HTMLElement;
  }

  async function settle() {
    harness.detectChanges();
    await harness.fixture.whenStable();
  }

  it('lists the last 30 days of changes with a summary', async () => {
    await open();
    const [start] = produce.historySince.mock.calls[0];
    expect(start).toBeInstanceOf(Date);
    expect(page.textContent).toContain('3 changes · 1 up · 1 down · 1 first price');
    expect(page.textContent).toContain('$30.00');
    expect(page.textContent).toContain('+10%');
  });

  it('reads everything when asked and filters by person and group', async () => {
    await open();
    buttonByText(page, 'All').click();
    await settle();
    await vi.waitFor(() => expect(produce.historySince).toHaveBeenLastCalledWith(null));
    await settle();
    const person = page.querySelector<HTMLSelectElement>('#history-person')!;
    person.value = 'beto';
    person.dispatchEvent(new Event('change'));
    await settle();
    expect(page.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(page.textContent).toContain('Tomato');
    person.value = '';
    person.dispatchEvent(new Event('change'));
    const group = page.querySelector<HTMLSelectElement>('#history-group')!;
    group.value = 'fruits';
    group.dispatchEvent(new Event('change'));
    await settle();
    expect(page.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(page.textContent).toContain('Lime');
  });
});

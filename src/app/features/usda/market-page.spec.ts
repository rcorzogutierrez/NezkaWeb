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
import { type UsdaMarket, toMarket } from '../../core/usda/usda';
import { UsdaService } from '../../core/usda/usda.service';
import { MarketPage } from './market-page';

const MARKET: UsdaMarket = toMarket([
  {
    dates: ['2026-12-15', '2026-12-16'],
    lines: [
      {
        key: 'fruits~bananas',
        group: 'fruits',
        commodity: 'Bananas',
        package: '40 lb cartons',
        origin: 'Costa Rica',
        variety: 'Green',
        lo: [16, 16],
        hi: [18, 19],
      },
      {
        key: 'fruits~limes',
        group: 'fruits',
        commodity: 'Limes',
        package: '40 lb cartons',
        origin: 'Colombia',
        size: '200s',
        lo: [28, 26],
        hi: [29, 28],
      },
    ],
  },
  {
    dates: ['2026-12-16'],
    lines: [{ key: 'veg~basil', group: 'herbs', commodity: 'Basil', lo: [4], hi: [4.5] }],
  },
]);

describe('MarketPage', () => {
  let harness: RouterTestingHarness;
  let page: HTMLElement;
  let produce: ProduceServiceMock;
  let market: ReturnType<typeof vi.fn>;
  const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;

  beforeEach(async () => {
    // jsdom has no modal dialogs.
    proto['showModal'] = function (this: HTMLDialogElement) {
      this.open = true;
    };
    proto['close'] = function (this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
    market = vi.fn<(fresh?: boolean) => Promise<UsdaMarket>>(async () => MARKET);
    produce = createProduceServiceMock([
      testProduce({
        id: 'banana',
        name: 'Banana',
        unit: '40 lbs',
        category: 'fruits',
        price: 22.5,
      }),
      testProduce({ id: 'lime', name: 'Lime', unit: '200 ct', category: 'fruits', price: 31 }),
      testProduce({ id: 'leek', usdaKey: 'fruits~bananas' }),
    ]);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'usda-market', component: MarketPage }]),
        provideProduceServiceMock(produce),
        { provide: UsdaService, useValue: { market } },
      ],
    });
    useLanguage('en');
    harness = await RouterTestingHarness.create('/usda-market');
    await settle();
    page = harness.routeNativeElement as HTMLElement;
  });

  afterEach(() => {
    delete proto['showModal'];
    delete proto['close'];
  });

  async function settle() {
    for (let i = 0; i < 3; i++) {
      harness.detectChanges();
      await harness.fixture.whenStable();
    }
  }

  const rows = () => [...page.querySelectorAll<HTMLButtonElement>('ul > li > button')];

  function radio(name: string, text: string): HTMLInputElement {
    return [...page.querySelectorAll<HTMLLabelElement>('label')]
      .find((l) => l.querySelector(`input[name="${name}"]`) && l.textContent?.includes(text))!
      .querySelector('input')!;
  }

  it('lists every line with its last price, change and paired product', () => {
    expect(rows().length).toBe(3);
    const bananas = rows().find((b) => b.textContent?.includes('Bananas'))!;
    expect(bananas.textContent).toContain('$17.50');
    expect(bananas.textContent).toContain('up $0.50 from the day before');
    expect(bananas.textContent).toContain('Leek');
    const limes = rows().find((b) => b.textContent?.includes('Limes'))!;
    expect(limes.textContent).toContain('down $1.50 from the day before');
    expect(limes.textContent).toContain('Pair');
    expect(page.textContent).toContain('Report of');
  });

  it('shows the paired lines first', async () => {
    produce.items.update((list) => [...list!, testProduce({ id: 'basil', usdaKey: 'veg~basil' })]);
    await settle();
    expect(rows().map((r) => r.textContent)).toEqual([
      expect.stringContaining('Bananas'),
      expect.stringContaining('Basil'),
      expect.stringContaining('Limes'),
    ]);
  });

  it('reads the prices again with Refresh', async () => {
    expect(market).toHaveBeenLastCalledWith(false);
    buttonByText(page, 'Refresh').click();
    await settle();
    expect(market).toHaveBeenLastCalledWith(true);
    expect(rows().length).toBe(3);
  });

  it('searches, also in Spanish, and filters by group and pairing', async () => {
    const search = page.querySelector<HTMLInputElement>('#usda-search')!;
    search.value = 'guineo';
    search.dispatchEvent(new Event('input'));
    await settle();
    expect(rows().map((r) => r.textContent)).toEqual([expect.stringContaining('Bananas')]);

    search.value = '';
    search.dispatchEvent(new Event('input'));
    radio('usda-group', 'Herbs').click();
    await settle();
    expect(rows().length).toBe(1);
    expect(rows()[0].textContent).toContain('Basil');

    radio('usda-group', 'All').click();
    radio('usda-pair', 'Not paired').click();
    await settle();
    expect(rows().length).toBe(2);
  });

  it('pairs a line with the suggested product and saves it', async () => {
    rows()
      .find((b) => b.textContent?.includes('Limes'))!
      .click();
    await settle();
    const dialog = page.querySelector('dialog')!;
    expect(dialog.open).toBe(true);
    const option = [...dialog.querySelectorAll('label')].find((l) =>
      l.textContent?.includes('Lime'),
    )!;
    expect(option.textContent).toContain('similar name');
    const box = option.querySelector('input')!;
    box.click();
    await settle();
    buttonByText(dialog as HTMLElement, 'Save').click();
    await settle();
    expect(produce.setUsdaKey).toHaveBeenCalledWith(['lime'], 'fruits~limes');
    expect(produce.setUsdaKey).toHaveBeenCalledWith([], null);
    expect(page.textContent).toContain('Pairing saved.');
  });

  it('unpairs a product', async () => {
    rows()
      .find((b) => b.textContent?.includes('Bananas'))!
      .click();
    await settle();
    const dialog = page.querySelector('dialog')!;
    const leek = [...dialog.querySelectorAll('label')].find((l) =>
      l.textContent?.includes('Leek'),
    )!;
    expect(leek.querySelector('input')!.checked).toBe(true);
    leek.querySelector('input')!.click();
    await settle();
    buttonByText(dialog as HTMLElement, 'Save').click();
    await settle();
    expect(produce.setUsdaKey).toHaveBeenCalledWith(['leek'], null);
  });
});

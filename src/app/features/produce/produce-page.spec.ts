import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { vi } from 'vitest';
import { createAuthServiceMock, provideAuthServiceMock } from '../../../testing/auth-service.mock';
import { buttonByText } from '../../../testing/dom';
import {
  type ProduceServiceMock,
  createProduceServiceMock,
  provideProduceServiceMock,
  testProduce,
} from '../../../testing/produce-service.mock';
import { useLanguage } from '../../../testing/setup';
import type { Produce } from '../../core/produce/produce';
import { ProducePage } from './produce-page';

describe('ProducePage', () => {
  let harness: RouterTestingHarness;
  let page: HTMLElement;
  let produce: ProduceServiceMock;

  // In the order the service gives them: by group, then name.
  async function open(
    list = [
      testProduce({
        id: 'papaya',
        name: 'Papaya',
        unit: '8-12 ct',
        category: 'fruits',
        price: null,
      }),
      testProduce({ id: 'bunch', unit: 'by bunch', price: 3 }),
      testProduce(),
    ],
  ) {
    produce = createProduceServiceMock(list);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'produce', component: ProducePage },
          { path: 'produce/:id', component: ProducePage },
        ]),
        provideProduceServiceMock(produce),
        provideAuthServiceMock(createAuthServiceMock()),
      ],
    });
    useLanguage('en');
    harness = await RouterTestingHarness.create('/produce');
    await settle();
    page = harness.routeNativeElement as HTMLElement;
  }

  async function settle() {
    harness.detectChanges();
    await harness.fixture.whenStable();
  }

  const priceInput = (label: string) =>
    page.querySelector<HTMLInputElement>(`[aria-label="Price of ${label}"]`)!;

  async function typePrice(label: string, value: string) {
    const input = priceInput(label);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle();
  }

  it('lists the items by group with their prices, the priced ones first', async () => {
    await open();
    expect(page.textContent).toContain('3 items · 2 with a price');
    const groups = [...page.querySelectorAll('th[scope=colgroup]')].map((th) =>
      th.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(groups).toEqual(['Vegetables', 'Fruits · No price']);
    expect(priceInput('Leek case').value).toBe('33.00');
    expect(priceInput('Papaya 8-12 ct').value).toBe('');
  });

  it('saves every changed price together', async () => {
    await open();
    await typePrice('Papaya 8-12 ct', '28');
    await typePrice('Leek case', '35.50');
    expect(page.textContent).toContain('2 unsaved changes');
    buttonByText(page, 'Save prices').click();
    await vi.waitFor(() => expect(produce.saveChanges).toHaveBeenCalledTimes(1));
    await settle();
    const [changes] = produce.saveChanges.mock.calls[0];
    expect(changes).toEqual(
      expect.arrayContaining([
        { id: 'papaya', price: 28, active: true },
        { id: 'leek', price: 35.5, active: true },
      ]),
    );
    expect(page.textContent).toContain('2 changes saved.');
  });

  it('does not save a price that is not a number', async () => {
    await open();
    await typePrice('Leek case', 'abc');
    buttonByText(page, 'Save prices').click();
    await settle();
    expect(produce.saveChanges).not.toHaveBeenCalled();
    expect(page.textContent).toContain('Fix the prices marked in red');
    expect(priceInput('Leek case').getAttribute('aria-invalid')).toBe('true');
  });

  it('filters to the items without a price', async () => {
    await open();
    buttonByText(page, 'No price').click();
    await settle();
    expect(page.querySelectorAll('tbody input[inputmode=decimal]')).toHaveLength(1);
    expect(priceInput('Papaya 8-12 ct')).toBeTruthy();
  });

  it('puts every item with a price first, or sorts as asked', async () => {
    await open([
      testProduce({ id: 'apple', name: 'Apple', unit: '', category: 'fruits', price: null }),
      testProduce({ id: 'banana', name: 'Banana', unit: '40 lbs', category: 'fruits', price: 5 }),
      testProduce(),
    ]);
    const names = () =>
      [...page.querySelectorAll('tbody th[scope=row] a[aria-label^="Edit"]')].map((a) =>
        a.textContent?.trim(),
      );
    expect(names()).toEqual(['Banana', 'Leek', 'Apple']);
    const sort = page.querySelector<HTMLSelectElement>('#produce-sort')!;
    sort.value = 'price';
    sort.dispatchEvent(new Event('change'));
    await settle();
    expect(names()).toEqual(['Leek', 'Banana', 'Apple']);
    // Sorted by price, the list runs across groups without titles.
    expect(page.querySelectorAll('th[scope=colgroup]')).toHaveLength(0);
  });

  it('quick filters count and show the items without a pack size', async () => {
    await open([
      testProduce({ id: 'apple', name: 'Apple', unit: '', category: 'fruits', price: null }),
      testProduce(),
    ]);
    const pill = [...page.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('No pack size'),
    )!;
    expect(pill.textContent).toContain('1');
    pill.click();
    await settle();
    expect(pill.getAttribute('aria-pressed')).toBe('true');
    expect(page.querySelectorAll('tbody input[inputmode=decimal]')).toHaveLength(1);
    const add = page.querySelector('[aria-label="Add pack size to Apple"]')!;
    expect(add.getAttribute('href')).toBe('/produce/apple?focus=unit');
  });

  it('shows whether the price went up and the one before, and opens its history', async () => {
    const at = { toDate: () => new Date(), toMillis: () => Date.now() };
    await open([
      testProduce({
        price: 33,
        previousPrice: 30,
        priceUpdatedAt: at as unknown as Produce['priceUpdatedAt'],
      }),
    ]);
    expect(page.textContent).toContain('was $30.00');
    expect(page.textContent).toContain('up');
    (page.querySelector('[aria-label^="See price history of Leek case"]') as HTMLElement).click();
    await settle();
    await vi.waitFor(() => expect(produce.historyOf).toHaveBeenCalledWith('leek'));
    expect(document.querySelector('#price-history-title')?.textContent?.trim()).toBe('Leek');
  });

  it('shows 25 items per page and keeps typed prices when the page changes', async () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      testProduce({ id: `p${i + 1}`, name: `Item ${String(i + 1).padStart(2, '0')}` }),
    );
    await open(many);
    const priceInputs = () => page.querySelectorAll('tbody input[inputmode=decimal]');
    expect(priceInputs()).toHaveLength(25);
    expect(page.textContent).toContain('1–25 of 30');
    await typePrice('Item 01 case', '40');
    (page.querySelector('[aria-label="Next page"]') as HTMLButtonElement).click();
    await settle();
    expect(priceInputs()).toHaveLength(5);
    // The group title is repeated at the top of the new page.
    expect(page.querySelector('th[scope=colgroup]')?.textContent?.trim()).toBe('Vegetables');
    await typePrice('Item 30 case', '41');
    buttonByText(page, 'Save prices').click();
    await vi.waitFor(() => expect(produce.saveChanges).toHaveBeenCalledTimes(1));
    expect(produce.saveChanges.mock.calls[0][0]).toEqual(
      expect.arrayContaining([
        { id: 'p1', price: 40, active: true },
        { id: 'p30', price: 41, active: true },
      ]),
    );
  });

  it('offers the starting list while there is nothing yet', async () => {
    await open([]);
    buttonByText(page, 'Load the 95 items').click();
    await settle();
    await vi.waitFor(() => expect(produce.seed).toHaveBeenCalled());
    expect(produce.seed.mock.calls[0][0]).toHaveLength(95);
  });

  it('adds a brand right from the list, and filters by brand', async () => {
    await open([
      testProduce({ id: 'banana', name: 'Banana', brands: ['Chiquita'] }),
      testProduce({ id: 'leek', name: 'Leek' }),
    ]);
    const add = page.querySelector<HTMLButtonElement>('[aria-label="Add a brand to Leek case"]')!;
    add.click();
    await settle();
    const picker = document.querySelector('dialog[aria-labelledby="brand-picker-title"]')!;
    const chiquita = [...picker.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].find(
      (b) => b.textContent?.includes('Chiquita'),
    )!;
    expect(chiquita.getAttribute('aria-pressed')).toBe('false');
    chiquita.click();
    await vi.waitFor(() => expect(produce.setBrands).toHaveBeenCalledWith('leek', ['Chiquita']));

    const filter = page.querySelector<HTMLSelectElement>('app-brand-filter select')!;
    filter.value = '-';
    filter.dispatchEvent(new Event('change'));
    await settle();
    expect(page.querySelectorAll('tbody input[inputmode=decimal]')).toHaveLength(0);
    filter.value = 'Chiquita';
    filter.dispatchEvent(new Event('change'));
    await settle();
    expect(page.querySelectorAll('tbody input[inputmode=decimal]')).toHaveLength(2);
  });
});

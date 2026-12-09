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
        provideRouter([{ path: 'produce', component: ProducePage }]),
        provideProduceServiceMock(produce),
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

  it('lists the items by group with their prices', async () => {
    await open();
    expect(page.textContent).toContain('3 items · 2 with a price');
    const groups = [...page.querySelectorAll('th[scope=colgroup]')].map((th) =>
      th.textContent?.trim(),
    );
    expect(groups).toEqual(['Fruits', 'Vegetables']);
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
    const only = [...page.querySelectorAll('label')]
      .find((l) => l.textContent?.includes('Only without price'))!
      .querySelector('input')!;
    only.checked = true;
    only.dispatchEvent(new Event('change'));
    await settle();
    expect(page.querySelectorAll('tbody input[inputmode=decimal]')).toHaveLength(1);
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
});

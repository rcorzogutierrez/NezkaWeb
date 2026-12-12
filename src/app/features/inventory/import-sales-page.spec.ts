import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { vi } from 'vitest';
import { buttonByText } from '../../../testing/dom';
import {
  type InventoryServiceMock,
  createInventoryServiceMock,
  provideInventoryServiceMock,
  testStock,
} from '../../../testing/inventory-service.mock';
import {
  createProduceServiceMock,
  provideProduceServiceMock,
  testProduce,
} from '../../../testing/produce-service.mock';
import { useLanguage } from '../../../testing/setup';
import { lineKey } from '../../core/inventory/qb-sales';
import { ImportSalesPage } from './import-sales-page';

const CSV = [
  'Type,Date,Num,Name,Item,Qty',
  'Invoice,12/11/2026,121301,La Fe,L24 Lime 200ct,6',
  'Invoice,12/11/2026,121302,La Fe,Mayonesa Nezka,5',
  'Invoice,12/11/2026,121303,El Bodegón,Tomato Roma,3',
  'Invoice,12/10/2026,121299,El Bodegón,Leek,2',
].join('\n');

describe('ImportSalesPage', () => {
  let harness: RouterTestingHarness;
  let page: HTMLElement;
  let inventory: InventoryServiceMock;

  async function settle() {
    harness.detectChanges();
    await harness.fixture.whenStable();
  }

  async function open() {
    inventory = createInventoryServiceMock([testStock({ id: 'lime', qty: 6 })], [], {
      map: new Map([['mayonesa nezka', null]]),
      imported: new Set([lineKey('Invoice', '121299', 'Leek')]),
    });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'inventory/import', component: ImportSalesPage }]),
        provideProduceServiceMock(
          createProduceServiceMock([
            testProduce(),
            testProduce({
              id: 'lime',
              name: 'Lime',
              unit: '200 ct',
              code: 'L24',
              category: 'fruits',
            }),
            testProduce({ id: 'tomato', name: 'Tomato', unit: '5x6' }),
          ]),
        ),
        provideInventoryServiceMock(inventory),
      ],
    });
    useLanguage('en');
    harness = await RouterTestingHarness.create('/inventory/import');
    await settle();
    page = harness.routeNativeElement as HTMLElement;
    const input = page.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, 'files', {
      value: [new File([CSV], 'Sales by Item Detail.csv', { type: 'text/csv' })],
    });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(async () => {
      await settle();
      expect(page.querySelector('tbody')).not.toBeNull();
    });
  }

  it('pairs by code and memory, asks for the rest, and skips lines already applied', async () => {
    await open();
    // Starts on what needs a choice.
    expect(page.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(page.textContent).toContain('Tomato Roma');
    buttonByText(page, 'All 4').click();
    await settle();
    const text = page.textContent ?? '';
    expect(text).toContain('Same code');
    expect(text).toContain('Not subtracted');
    expect(text).toContain('Skipped: already subtracted');
    expect(text).toContain('Subtract 6 cases');
    expect(text).toContain('Would run out');
  });

  it('subtracts what is paired and remembers the choices', async () => {
    await open();
    const select = page.querySelector('select') as HTMLSelectElement;
    select.value = 'tomato';
    select.dispatchEvent(new Event('change'));
    await settle();
    buttonByText(page, 'Subtract 9 cases').click();
    await vi.waitFor(() => expect(inventory.importSales).toHaveBeenCalled());
    const [fileName, apply, all, pairings] = inventory.importSales.mock.calls[0];
    expect(fileName).toBe('Sales by Item Detail.csv');
    expect(apply.map((a) => [a.item.id, a.line.qty])).toEqual([
      ['lime', 6],
      ['tomato', 3],
    ]);
    expect(all).toHaveLength(4);
    expect([...pairings.values()]).toEqual([
      { item: 'L24 Lime 200ct', produceId: 'lime' },
      { item: 'Tomato Roma', produceId: 'tomato' },
    ]);
    await settle();
    expect(page.textContent).toContain('Done: 9 cases subtracted');
  });

  it('suggests similar items and marks the rest as not in inventory, remembered', async () => {
    await open();
    const similar = page.querySelector('optgroup[label="Similar"]');
    expect(similar?.textContent).toContain('Tomato');
    buttonByText(page, 'Do not subtract the 1 left').click();
    await settle();
    expect(page.textContent).not.toContain('Choose the item');
    buttonByText(page, 'Subtract 6 cases').click();
    await vi.waitFor(() => expect(inventory.importSales).toHaveBeenCalled());
    const pairings = inventory.importSales.mock.calls[0][3];
    expect(pairings.get('tomato roma')).toEqual({ item: 'Tomato Roma', produceId: null });
  });
});

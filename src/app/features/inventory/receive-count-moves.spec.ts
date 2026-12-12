import { Component } from '@angular/core';
import type { Timestamp } from 'firebase/firestore';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { vi } from 'vitest';
import { buttonByText } from '../../../testing/dom';
import {
  type InventoryServiceMock,
  createInventoryServiceMock,
  provideInventoryServiceMock,
  testMove,
  testStock,
} from '../../../testing/inventory-service.mock';
import {
  createProduceServiceMock,
  provideProduceServiceMock,
  testProduce,
} from '../../../testing/produce-service.mock';
import { useLanguage } from '../../../testing/setup';
import { PdfService } from '../../core/pdf/pdf.service';
import { CountPage } from './count-page';
import { MovesPage } from './moves-page';
import { ReceivePage } from './receive-page';

@Component({ template: '' })
class Blank {}

describe('inventory pages', () => {
  let harness: RouterTestingHarness;
  let page: HTMLElement;
  let inventory: InventoryServiceMock;

  async function settle() {
    harness.detectChanges();
    await harness.fixture.whenStable();
  }

  function typeIn(input: HTMLInputElement, value: string) {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  async function open(url: string, counted = true) {
    localStorage.clear();
    const countedAt = counted ? ({ toDate: () => new Date(2026, 11, 1) } as Timestamp) : null;
    inventory = createInventoryServiceMock(
      [
        testStock({ id: 'leek', qty: 7, countedAt }),
        testStock({ id: 'banana', qty: 6, countedAt }),
      ],
      [
        testMove(),
        testMove({
          id: 'm2',
          kind: 'sale',
          qty: -3,
          after: 7,
          ref: 'Invoice 121301',
          party: 'La Fe',
        }),
      ],
    );
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'inventory', component: Blank },
            { path: 'inventory/receive', component: ReceivePage },
            { path: 'inventory/count', component: CountPage },
            { path: 'inventory/moves', component: MovesPage },
          ],
          withComponentInputBinding(),
        ),
        provideProduceServiceMock(
          createProduceServiceMock([
            testProduce(),
            testProduce({ id: 'banana', name: 'Banana', unit: '40 lbs', category: 'fruits' }),
          ]),
        ),
        provideInventoryServiceMock(inventory),
        { provide: PdfService, useValue: { download: vi.fn() } },
      ],
    });
    useLanguage('en');
    harness = await RouterTestingHarness.create(url);
    await settle();
    page = harness.routeNativeElement as HTMLElement;
  }

  it('receives goods: starts with the item asked for, adds another, saves', async () => {
    await open('/inventory/receive?add=leek');
    expect(page.querySelector('[data-line="leek"]')).not.toBeNull();
    typeIn(page.querySelector('#receive-search') as HTMLInputElement, 'bana');
    await settle();
    (page.querySelector('ul button') as HTMLButtonElement).click();
    await settle();
    typeIn(
      page.querySelector('input[aria-label="Cases of Banana 40 lbs"]') as HTMLInputElement,
      '20',
    );
    typeIn(
      page.querySelector(
        'input[aria-label="Cost per case of Banana 40 lbs (optional)"]',
      ) as HTMLInputElement,
      '16.50',
    );
    typeIn(page.querySelector('#receive-supplier') as HTMLInputElement, 'Pedro');
    await settle();
    expect(page.textContent?.replace(/\s+/g, ' ')).toContain('2 items · 21 cases · $330.00');
    buttonByText(page, 'Save receipt').click();
    await vi.waitFor(() => expect(inventory.receive).toHaveBeenCalled());
    const [receipt] = inventory.receive.mock.calls[0];
    expect(receipt.supplier).toBe('Pedro');
    expect(receipt.lines.map((l) => [l.item.id, l.qty, l.cost])).toEqual([
      ['leek', 1, null],
      ['banana', 20, 16.5],
    ]);
  });

  it('counts: shows the difference and corrects only what was counted', async () => {
    await open('/inventory/count');
    typeIn(
      page.querySelector('input[aria-label="Cases counted of Banana 40 lbs"]') as HTMLInputElement,
      '4',
    );
    typeIn(
      page.querySelector('input[aria-label="Cases counted of Leek case"]') as HTMLInputElement,
      '7',
    );
    await settle();
    expect(page.textContent).toContain('2 missing');
    expect(page.textContent).toContain('Matches');
    expect(localStorage.getItem('nezka.inventoryCount')).toContain('banana');
    const reason = page.querySelector('select[id="reason-banana"]') as HTMLSelectElement;
    reason.value = 'loss';
    reason.dispatchEvent(new Event('change'));
    await settle();
    buttonByText(page, 'Finish').click();
    await vi.waitFor(() => expect(inventory.count).toHaveBeenCalled());
    const [lines] = inventory.count.mock.calls[0];
    expect(lines.map((l) => [l.item.id, l.counted, l.reason])).toEqual([['banana', 4, 'loss']]);
    expect(localStorage.getItem('nezka.inventoryCount')).toBeNull();
  });

  it('takes the first count as the starting stock, without over or short', async () => {
    await open('/inventory/count', false);
    expect(page.textContent).toContain('First count');
    typeIn(
      page.querySelector('input[aria-label="Cases counted of Banana 40 lbs"]') as HTMLInputElement,
      '9',
    );
    typeIn(
      page.querySelector('input[aria-label="Cases counted of Leek case"]') as HTMLInputElement,
      '7',
    );
    await settle();
    const text = page.textContent ?? '';
    expect(text).toContain('Starting');
    expect(text).not.toContain('extra');
    expect(page.querySelector('select[id="reason-banana"]')).toBeNull();
    buttonByText(page, 'Finish').click();
    await vi.waitFor(() => expect(inventory.count).toHaveBeenCalled());
    const [lines] = inventory.count.mock.calls[0];
    expect(lines.map((l) => [l.item.id, l.counted, l.reason, l.note])).toEqual([
      ['leek', 7, 'count', 'Starting stock'],
      ['banana', 9, 'count', 'Starting stock'],
    ]);
  });

  it('lists movements and filters them by kind', async () => {
    await open('/inventory/moves');
    await vi.waitFor(async () => {
      await settle();
      expect(page.querySelectorAll('tbody tr')).toHaveLength(2);
    });
    expect(page.textContent).toContain('Invoice 121301');
    expect(page.textContent).toContain('−3');
    const sales = [...page.querySelectorAll('label')].find((l) =>
      l.textContent?.includes('QuickBooks sales'),
    )!;
    sales.querySelector('input')!.dispatchEvent(new Event('change'));
    await settle();
    expect(page.querySelectorAll('tbody tr')).toHaveLength(1);
  });
});

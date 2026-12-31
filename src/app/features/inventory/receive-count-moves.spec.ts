import { Component } from '@angular/core';
import type { Timestamp } from 'firebase/firestore';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { vi } from 'vitest';
import {
  createAuthServiceMock,
  provideAuthServiceMock,
  testUser,
} from '../../../testing/auth-service.mock';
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
import {
  type PhysicalCountServiceMock,
  createPhysicalCountServiceMock,
  providePhysicalCountServiceMock,
  testCount,
} from '../../../testing/physical-count-service.mock';
import { useLanguage } from '../../../testing/setup';
import { PdfService } from '../../core/pdf/pdf.service';
import { todayIso } from '../../core/estimates/estimate';
import { CountPage } from './count-page';
import { CountReviewPage } from './count-review-page';
import { CountsPage } from './counts-page';
import { MovesPage } from './moves-page';
import { ReceivePage } from './receive-page';

@Component({ template: '' })
class Blank {}

describe('inventory pages', () => {
  let harness: RouterTestingHarness;
  let page: HTMLElement;
  let inventory: InventoryServiceMock;
  let counts: PhysicalCountServiceMock;

  async function settle() {
    harness.detectChanges();
    await harness.fixture.whenStable();
  }

  /** A button whose text has these words (phone and desktop labels both render here). */
  function buttonWith(text: string): HTMLButtonElement {
    const el = [...page.querySelectorAll('button')].find((b) => b.textContent?.includes(text));
    if (!el) throw new Error(`No button with "${text}"`);
    return el;
  }

  function typeIn(input: HTMLInputElement, value: string) {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  const defaultItems = [
    testProduce(),
    testProduce({ id: 'banana', name: 'Banana', unit: '40 lbs', category: 'fruits' }),
  ];

  async function open(
    url: string,
    counted = true,
    list = [testCount({ day: todayIso() })],
    items = defaultItems,
  ) {
    counts = createPhysicalCountServiceMock(list);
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
            { path: 'inventory/counts', component: CountsPage },
            { path: 'inventory/counts/:day', component: CountReviewPage },
            { path: 'inventory/moves', component: MovesPage },
          ],
          withComponentInputBinding(),
        ),
        provideProduceServiceMock(createProduceServiceMock(items)),
        provideInventoryServiceMock(inventory),
        providePhysicalCountServiceMock(counts),
        provideAuthServiceMock(createAuthServiceMock(testUser({ name: 'Luis' }))),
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

  it('counts without showing what the app says, saves as it goes, then opens the review', async () => {
    await open('/inventory/count');
    expect(page.textContent).not.toContain('App says');
    expect((page.querySelector('#count-who') as HTMLInputElement).value).toBe('Luis');
    typeIn(
      page.querySelector('input[aria-label="Cases counted of Banana 40 lbs"]') as HTMLInputElement,
      '4',
    );
    await settle();
    await vi.waitFor(() => expect(counts.saveCounts).toHaveBeenCalled(), { timeout: 2000 });
    const [day, changes] = counts.saveCounts.mock.calls[0];
    expect(day).toBe(todayIso());
    expect([...changes]).toEqual([['banana', { total: 4 }]]);
    expect(page.textContent).toContain('1 of 2 counted');
    buttonByText(page, 'Finish and see differences').click();
    await vi.waitFor(() => expect(counts.finish).toHaveBeenCalledWith(todayIso()));
    await vi.waitFor(() =>
      expect(harness.routeNativeElement?.textContent).toContain('Review count'),
    );
  });

  it('counts each brand apart and saves their sum', async () => {
    await open(
      '/inventory/count',
      true,
      [testCount({ day: todayIso() })],
      [
        testProduce(),
        testProduce({
          id: 'banana',
          name: 'Banana',
          unit: '40 lbs',
          category: 'fruits',
          brands: ['Chiquita', 'Del Monte'],
        }),
      ],
    );
    buttonWith('All').click();
    await settle();
    typeIn(
      page.querySelector(
        'input[aria-label="Cases counted of Banana 40 lbs · Chiquita"]',
      ) as HTMLInputElement,
      '10',
    );
    typeIn(
      page.querySelector(
        'input[aria-label="Cases counted of Banana 40 lbs · Del Monte"]',
      ) as HTMLInputElement,
      '5',
    );
    await settle();
    expect(page.textContent?.replace(/\s+/g, ' ')).toContain('Total 15');
    await vi.waitFor(() => expect(counts.saveCounts).toHaveBeenCalled(), { timeout: 2000 });
    const [, changes] = counts.saveCounts.mock.calls[0];
    expect([...changes]).toEqual([
      ['banana', { total: 15, brands: { Chiquita: 10, 'Del Monte': 5 } }],
    ]);
    expect(page.textContent).toContain('1 of 2 counted');
  });

  it('keeps a count made before the item had brands', async () => {
    await open(
      '/inventory/count',
      true,
      [testCount({ day: todayIso(), counts: new Map([['banana', 4]]) })],
      [
        testProduce(),
        testProduce({ id: 'banana', name: 'Banana', unit: '40 lbs', brands: ['Chiquita'] }),
      ],
    );
    buttonWith('All').click();
    await settle();
    expect(page.textContent?.replace(/\s+/g, ' ')).toContain('Total 4');
    expect(page.textContent).toContain('1 of 2 counted');
  });

  it('shows how many of each brand on the review', async () => {
    const day = todayIso();
    await open(`/inventory/counts/${day}`, true, [
      testCount({
        day,
        status: 'done',
        counts: new Map([['banana', 15]]),
        brandCounts: new Map([
          [
            'banana',
            new Map([
              ['Chiquita', 10],
              ['Del Monte', 5],
            ]),
          ],
        ]),
      }),
    ]);
    buttonWith('All').click();
    await settle();
    expect(page.textContent).toContain('Chiquita 10 · Del Monte 5');
    buttonWith('Adjust inventory').click();
    await vi.waitFor(() => expect(counts.close).toHaveBeenCalled());
    const [, lines] = counts.close.mock.calls[0];
    expect(lines[0].brands).toEqual([
      { brand: 'Chiquita', counted: 10 },
      { brand: 'Del Monte', counted: 5 },
    ]);
  });

  it('asks who counts before starting', async () => {
    await open('/inventory/count', true, []);
    typeIn(page.querySelector('#count-who') as HTMLInputElement, '');
    buttonByText(page, 'Start count').click();
    await settle();
    expect(page.textContent).toContain('Type who is counting.');
    expect(counts.start).not.toHaveBeenCalled();
    typeIn(page.querySelector('#count-who') as HTMLInputElement, 'Luis');
    buttonByText(page, 'Start count').click();
    await vi.waitFor(() => expect(counts.start).toHaveBeenCalledWith(todayIso(), 'Luis'));
  });

  it('reviews: shows the difference and adjusts only what changed', async () => {
    const day = todayIso();
    await open(`/inventory/counts/${day}`, true, [
      testCount({
        day,
        status: 'done',
        counts: new Map([
          ['banana', 4],
          ['leek', 7],
        ]),
      }),
    ]);
    expect(page.textContent).toContain('2 short');
    expect(page.textContent).toContain('Counted by Luis');
    const reason = page.querySelector('select[id="reason-banana"]') as HTMLSelectElement;
    reason.value = 'loss';
    reason.dispatchEvent(new Event('change'));
    await settle();
    buttonWith('Adjust inventory').click();
    await vi.waitFor(() => expect(counts.close).toHaveBeenCalled());
    const [, lines, toAdjust, adjust, note] = counts.close.mock.calls[0];
    expect(adjust).toBe(true);
    expect(toAdjust.map((l) => [l.item.id, l.counted, l.reason])).toEqual([['banana', 4, 'loss']]);
    expect(lines.map((l) => [l.id, l.counted, l.app, l.reason])).toEqual([
      ['banana', 4, 6, 'loss'],
      ['leek', 7, 7, 'count'],
    ]);
    expect(note).toContain('counted by Luis');
  });

  it('keeps a count without adjusting', async () => {
    const day = todayIso();
    await open(`/inventory/counts/${day}`, true, [
      testCount({ day, status: 'done', counts: new Map([['banana', 4]]) }),
    ]);
    buttonWith('Keep without adjusting').click();
    await vi.waitFor(() => expect(counts.close).toHaveBeenCalled());
    expect(counts.close.mock.calls[0][3]).toBe(false);
  });

  it('takes the first count as the starting stock, without over or short', async () => {
    const day = todayIso();
    await open(`/inventory/counts/${day}`, false, [
      testCount({
        day,
        status: 'done',
        counts: new Map([
          ['banana', 9],
          ['leek', 7],
        ]),
      }),
    ]);
    expect(page.textContent).toContain('First count');
    expect(page.querySelector('select[id="reason-banana"]')).toBeNull();
    buttonWith('Adjust inventory').click();
    await vi.waitFor(() => expect(counts.close).toHaveBeenCalled());
    const [, , toAdjust] = counts.close.mock.calls[0];
    expect(toAdjust.map((l) => [l.item.id, l.counted, l.reason, l.note])).toEqual([
      ['banana', 9, 'count', 'Starting stock'],
      ['leek', 7, 'count', 'Starting stock'],
    ]);
  });

  it('lists the counts with who counted and their state', async () => {
    await open('/inventory/counts', true, [
      testCount({ day: todayIso(), status: 'open', countedBy: 'Luis' }),
      testCount({
        day: '2026-12-01',
        status: 'adjusted',
        countedBy: 'Rafa',
        closedByName: 'Rafa',
        lines: [
          {
            id: 'banana',
            name: 'Banana',
            unit: '40 lbs',
            category: 'fruits',
            counted: 4,
            app: 6,
            reason: 'loss',
            initial: false,
            brands: [],
          },
        ],
      }),
    ]);
    const text = page.textContent ?? '';
    expect(text).toContain('Counting');
    expect(text).toContain('Adjusted');
    expect(text).toContain('Rafa');
    expect(text).toContain("Continue today's count");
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

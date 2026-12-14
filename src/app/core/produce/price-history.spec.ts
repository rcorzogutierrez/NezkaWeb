import type { Timestamp } from 'firebase/firestore';
import { testPriceChange, testProduce } from '../../../testing/produce-service.mock';
import {
  changeKind,
  changePercent,
  compareChanges,
  historyStats,
  matchesChangeSearch,
  rangeStart,
  toPriceChange,
} from './price-history';
import { priceHistorySheet } from './price-history-xlsx';
import { meetsCheck, produceSorter, toProduce } from './produce';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 12, 15);
const stamp = (ms: number) => ({ toMillis: () => ms, toDate: () => new Date(ms) }) as Timestamp;

describe('price history', () => {
  it('reads entries defensively', () => {
    expect(toPriceChange('h', { before: 0, after: 'x', category: 'meat' })).toMatchObject({
      before: null,
      after: null,
      category: 'other',
      name: '',
      byName: '',
    });
  });

  it('tells the kind and size of a change', () => {
    expect(changeKind({ before: 35, after: 38 })).toBe('up');
    expect(changeKind({ before: 38, after: 35 })).toBe('down');
    expect(changeKind({ before: null, after: 35 })).toBe('first');
    expect(changeKind({ before: 35, after: null })).toBe('cleared');
    expect(changePercent({ before: 35, after: 38 })).toBe(8.6);
    expect(changePercent({ before: null, after: 38 })).toBeNull();
  });

  it('sorts newest first, keeps lowest and highest, and searches name and unit', () => {
    const old = testPriceChange({ id: 'a', at: stamp(NOW - DAY), before: 34, after: 36.5 });
    const recent = testPriceChange({ id: 'b', at: stamp(NOW), before: 36.5, after: 38 });
    expect([old, recent].sort(compareChanges).map((c) => c.id)).toEqual(['b', 'a']);
    expect(historyStats([recent, old])).toEqual({ low: 34, high: 38 });
    expect(matchesChangeSearch(old, 'leek CASE')).toBe(true);
    expect(matchesChangeSearch(old, 'tomato')).toBe(false);
    expect(matchesChangeSearch(old, 'lk', 'LK')).toBe(true);
    expect(matchesChangeSearch(old, 'lk')).toBe(false);
  });

  it('starts the date windows at midnight', () => {
    const now = new Date(2026, 11, 12, 15, 30);
    expect(rangeStart('all', now)).toBeNull();
    expect(rangeStart('today', now)).toEqual(new Date(2026, 11, 12));
    expect(rangeStart('30d', now)).toEqual(new Date(2026, 10, 13));
  });

  it('writes one row per change in the Excel sheet', () => {
    const sheet = priceHistorySheet(
      [testPriceChange(), testPriceChange({ id: 'h2', before: null })],
      {
        title: 'History',
        subtitle: 'All',
        headers: ['Date', 'Item', 'Pack', 'Group', 'Before', 'Now', 'Change', 'Who'],
        groups: {
          fruits: 'Fruits',
          vegetables: 'Vegetables',
          greens: 'Greens',
          herbs: 'Herbs',
          roots: 'Roots',
          other: 'Other',
        },
        firstPrice: 'first price',
        cleared: 'removed',
        when: () => 'today',
      },
    );
    expect(sheet.rows).toHaveLength(6);
    expect(sheet.rows[4].map((c) => c?.value)).toEqual([
      'today',
      'Leek',
      'case',
      'Vegetables',
      '30.00',
      '33.00',
      '+10%',
      'Ana',
    ]);
    expect(sheet.rows[5]?.[6]?.value).toBe('first price');
  });
});

describe('produce sorting and quick filters', () => {
  const apple = testProduce({ id: 'apple', name: 'Apple', category: 'fruits', price: null });
  const banana = testProduce({
    id: 'banana',
    name: 'Banana',
    category: 'fruits',
    price: 22,
    priceUpdatedAt: stamp(NOW - 40 * DAY),
  });
  const leek = testProduce({ price: 33, priceUpdatedAt: stamp(NOW - DAY), unit: '' });
  const ids = (list: readonly ReturnType<typeof testProduce>[]) => list.map((p) => p.id);

  it('sorts priced first in each group, by change, by age and by price', () => {
    const all = [apple, banana, leek];
    expect(ids([...all].sort(produceSorter('priced')))).toEqual(['banana', 'apple', 'leek']);
    expect(ids([...all].sort(produceSorter('group')))).toEqual(['apple', 'banana', 'leek']);
    expect(ids([...all].sort(produceSorter('recent')))).toEqual(['leek', 'banana', 'apple']);
    expect(ids([...all].sort(produceSorter('stale')))).toEqual(['banana', 'leek', 'apple']);
    expect(ids([...all].sort(produceSorter('price')))).toEqual(['leek', 'banana', 'apple']);
  });

  it('finds old prices, this week changes, missing pack sizes and items not for sale', () => {
    expect(meetsCheck(banana, 'stale', NOW)).toBe(true);
    expect(meetsCheck(leek, 'stale', NOW)).toBe(false);
    expect(meetsCheck(leek, 'week', NOW)).toBe(true);
    expect(meetsCheck(banana, 'week', NOW)).toBe(false);
    expect(meetsCheck(leek, 'noUnit', NOW)).toBe(true);
    expect(meetsCheck({ ...leek, active: false }, 'inactive', NOW)).toBe(true);
  });

  it('keeps the previous price only when the document has one', () => {
    expect(toProduce('x', { name: 'Leek', price: 3 }).previousPrice).toBeUndefined();
    expect(
      toProduce('x', { name: 'Leek', price: 3, previousPrice: null }).previousPrice,
    ).toBeNull();
    expect(toProduce('x', { name: 'Leek', price: 3, previousPrice: 2.5 }).previousPrice).toBe(2.5);
  });
});

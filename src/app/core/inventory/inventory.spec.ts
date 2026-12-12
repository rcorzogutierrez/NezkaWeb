import { testProduce } from '../../../testing/produce-service.mock';
import { testStock } from '../../../testing/inventory-service.mock';
import {
  meetsStockCheck,
  nextDay,
  orderText,
  parseQty,
  stockLevel,
  stockRows,
  stockSorter,
  toOrder,
} from './inventory';

describe('inventory', () => {
  it('tells good, low and out apart; untracked items are "none"', () => {
    expect(stockLevel(undefined)).toBe('none');
    expect(stockLevel(testStock({ qty: 0 }))).toBe('out');
    expect(stockLevel(testStock({ qty: -2 }))).toBe('out');
    expect(stockLevel(testStock({ qty: 4, min: 4 }))).toBe('low');
    expect(stockLevel(testStock({ qty: 5, min: 4 }))).toBe('ok');
    expect(stockLevel(testStock({ qty: 1, min: null }))).toBe('ok');
  });

  const items = [
    testProduce({ id: 'a', name: 'Avocado', category: 'fruits' }),
    testProduce({ id: 'b', name: 'Banana', category: 'fruits' }),
    testProduce({ id: 'c', name: 'Celery', category: 'vegetables' }),
    testProduce({ id: 'd', name: 'Dill', category: 'herbs', active: false }),
    testProduce({ id: 'e', name: 'Eggplant', category: 'vegetables', active: false }),
  ];
  const stock = new Map([
    ['b', testStock({ id: 'b', qty: 2, min: 5 })],
    ['c', testStock({ id: 'c', qty: 0, min: 3 })],
    ['e', testStock({ id: 'e', qty: 4 })],
  ]);

  it('lists items sold, and items not sold that still have boxes', () => {
    expect(stockRows(items, stock).map((r) => r.item.id)).toEqual(['a', 'b', 'c', 'e']);
  });

  it('puts what is missing first within each group, and orders what to buy', () => {
    const rows = stockRows(items, stock);
    expect([...rows].sort(stockSorter('need')).map((r) => r.item.id)).toEqual(['b', 'a', 'c', 'e']);
    expect(toOrder(rows).map((r) => r.item.id)).toEqual(['c', 'b']);
    expect(rows.filter((r) => meetsStockCheck(r, 'noMin')).map((r) => r.item.id)).toEqual(['e']);
    expect(
      orderText(toOrder(rows), {
        title: 'Order',
        line: (name, qty, min) => `${name}: ${qty}/${min}`,
      }),
    ).toBe('Order\n\nCelery case: 0/3\nBanana case: 2/5');
  });

  it('reads boxes as typed', () => {
    expect(parseQty('')).toBeNull();
    expect(parseQty('12')).toBe(12);
    expect(parseQty('2.5')).toBe(2.5);
    expect(parseQty('1,200')).toBe(1200);
    expect(parseQty('abc')).toBeNaN();
    expect(nextDay('2026-12-31')).toBe('2027-01-01');
  });
});

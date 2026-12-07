import { testProduce } from '../../../testing/produce-service.mock';
import {
  compareProduce,
  matchesProduceSearch,
  normalizeProduce,
  priceListFileName,
  priceListItems,
  toProduce,
} from './produce';
import { PRODUCE_SEED } from './produce-seed';

describe('produce', () => {
  it('reads documents defensively', () => {
    const p = toProduce('x', { name: 'Leek', price: 0, category: 'meat', active: false });
    expect(p).toMatchObject({
      code: '',
      name: 'Leek',
      unit: '',
      price: null,
      category: 'other',
      active: false,
    });
    expect(toProduce('y', { name: 'Corn', price: 18, category: 'vegetables' }).price).toBe(18);
  });

  it('stores trimmed text, prices in cents and 0 as no price', () => {
    const base = {
      code: ' l24 ',
      name: ' Leek ',
      unit: ' case ',
      category: 'vegetables',
      active: true,
    } as const;
    expect(normalizeProduce({ ...base, price: 3.456 })).toEqual({
      ...base,
      code: 'L24',
      name: 'Leek',
      unit: 'case',
      price: 3.46,
    });
    expect(normalizeProduce({ ...base, price: 0 }).price).toBeNull();
  });

  it('sorts by group, then name and unit', () => {
    const list = [
      testProduce({ id: 'a', name: 'Leek', unit: 'case', category: 'vegetables' }),
      testProduce({ id: 'b', name: 'Papaya', category: 'fruits' }),
      testProduce({ id: 'c', name: 'Leek', unit: 'by bunch', category: 'vegetables' }),
      testProduce({ id: 'd', name: 'Beet', category: 'vegetables' }),
    ];
    expect([...list].sort(compareProduce).map((p) => p.id)).toEqual(['b', 'd', 'c', 'a']);
  });

  it('searches name and unit without accents or case', () => {
    const p = testProduce({ name: 'Jalapeño Pepper', unit: '50 lbs' });
    expect(matchesProduceSearch(p, 'jalapeno')).toBe(true);
    expect(matchesProduceSearch(p, 'pepper 50')).toBe(true);
    expect(matchesProduceSearch(p, 'onion')).toBe(false);
    expect(matchesProduceSearch({ ...p, code: 'L24' }, 'l24')).toBe(true);
  });

  it('puts on the list only active items with a price, unless asked for all', () => {
    const list = [
      testProduce({ id: 'priced' }),
      testProduce({ id: 'unpriced', price: null }),
      testProduce({ id: 'off', active: false }),
    ];
    expect(priceListItems(list, false).map((p) => p.id)).toEqual(['priced']);
    expect(priceListItems(list, true).map((p) => p.id)).toEqual(['priced', 'unpriced']);
    expect(priceListFileName('2026-12-07')).toBe('Price_List_Elpidio_Jr_2026-12-07.pdf');
  });

  it('starts from the 95 items of the 10/06/2026 list, 22 of them priced', () => {
    expect(PRODUCE_SEED).toHaveLength(95);
    expect(PRODUCE_SEED.filter((p) => p.price !== null)).toHaveLength(22);
    expect(PRODUCE_SEED).toContainEqual({
      code: '',
      name: 'Leek',
      unit: 'by bunch',
      category: 'vegetables',
      price: 3,
      active: true,
    });
  });
});

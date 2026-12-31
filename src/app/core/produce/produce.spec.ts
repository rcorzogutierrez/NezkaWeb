import { testProduce } from '../../../testing/produce-service.mock';
import {
  NO_BRAND,
  brandsInUse,
  cleanBrands,
  compareProduce,
  matchesProduceSearch,
  normalizeProduce,
  priceListFileName,
  meetsBrandFilter,
  priceListItems,
  produceName,
  splitNameNote,
  toProduce,
  palletBaseOf,
  parseBase,
  listNote,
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
      note: '',
      brands: [],
      palletBase: 10,
      brandBases: {},
      brandNotes: {},
      internalNote: ' Comes from  Salinas \n\n\n\nAsk Coastline ',
      category: 'vegetables',
      active: true,
    } as const;
    expect(normalizeProduce({ ...base, price: 3.456 })).toEqual({
      ...base,
      code: 'L24',
      name: 'Leek',
      unit: 'case',
      internalNote: 'Comes from Salinas\n\nAsk Coastline',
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
      note: '',
      brands: [],
      palletBase: null,
      brandBases: {},
      brandNotes: {},
      internalNote: '',
      unit: 'by bunch',
      category: 'vegetables',
      price: 3,
      active: true,
    });
  });

  it('keeps brands tidy: one spacing, no doubles, at most 10', () => {
    expect(cleanBrands(['  Del   Monte ', 'chiquita', 'Chiquita', '', 'Del Monte'])).toEqual([
      'Del Monte',
      'chiquita',
    ]);
    expect(cleanBrands(Array.from({ length: 12 }, (_, i) => `B${i}`))).toHaveLength(10);
  });

  it('shows the notes of the brands together on the list, each once', () => {
    const item = testProduce({
      name: 'Lettuce Iceberg',
      note: 'Old',
      brands: ['Queen Victoria', 'American Classic', 'Taylor Farms'],
      brandNotes: { 'queen victoria': 'California', 'American Classic': 'Canada', Gone: 'Peru' },
    });
    expect(listNote(item)).toBe('California / Canada');
    expect(produceName(item)).toBe('Lettuce Iceberg (California / Canada)');
    expect(
      listNote({
        ...item,
        brandNotes: { 'Queen Victoria': 'California', 'Taylor Farms': 'california' },
      }),
    ).toBe('California');
    expect(listNote({ ...item, brandNotes: {} })).toBe('Old');
    expect(produceName({ name: 'Corn' })).toBe('Corn');
    const saved = normalizeProduce({
      code: '',
      name: 'Lettuce Iceberg',
      unit: '',
      note: '',
      brands: ['Queen Victoria', 'American Classic'],
      brandNotes: { 'queen victoria': '  California  ', 'American Classic': ' ', Gone: 'Peru' },
      palletBase: null,
      brandBases: {},
      internalNote: '',
      category: 'greens',
      price: null,
      active: true,
    });
    expect(saved.brandNotes).toEqual({ 'Queen Victoria': 'California' });
    expect(
      toProduce('x', { name: 'A', brandNotes: { B: 'Canada', C: 3, D: ' ' } }).brandNotes,
    ).toEqual({ B: 'Canada' });
    expect(matchesProduceSearch(item, 'canada')).toBe(true);
  });

  it('keeps a whole pallet base, per brand when the item has brands', () => {
    expect(parseBase('')).toBeNull();
    expect(parseBase(' 10 ')).toBe(10);
    for (const bad of ['0', '1000', '2.5', 'ten', '-3']) expect(parseBase(bad)).toBeNaN();
    const data = {
      code: '',
      name: 'Lettuce Iceberg',
      unit: '24 ct',
      note: '',
      brandNotes: {},
      internalNote: '',
      category: 'greens',
      price: null,
      active: true,
    } as const;
    const withBrands = normalizeProduce({
      ...data,
      brands: ['Queen Victoria', 'American Classic'],
      palletBase: 8,
      brandBases: { 'queen victoria': 10, 'Gone Brand': 9, 'American Classic': 2.5 },
    });
    expect(withBrands.palletBase).toBeNull();
    expect(withBrands.brandBases).toEqual({ 'Queen Victoria': 10 });
    expect(
      normalizeProduce({ ...data, brands: [], palletBase: 12, brandBases: { X: 3 } }),
    ).toMatchObject({ palletBase: 12, brandBases: {} });
    const item = testProduce({ palletBase: 8, brandBases: { 'Queen Victoria': 10 } });
    expect(palletBaseOf(item, 'queen victoria')).toBe(10);
    expect(palletBaseOf(item, 'Other')).toBe(8);
    expect(palletBaseOf(item)).toBe(8);
    expect(
      toProduce('x', { name: 'A', palletBase: 0, brandBases: { B: 'x', C: 6 } }),
    ).toMatchObject({ palletBase: null, brandBases: { C: 6 } });
  });

  it('seeds a note typed in the name as a note', () => {
    expect(PRODUCE_SEED.some((p) => /\(.+\)$/.test(p.name))).toBe(false);
  });

  it('lists the brands in use with how many items, and filters by them', () => {
    const items = [
      testProduce({ id: 'a', brands: ['Chiquita', 'Del Monte'] }),
      testProduce({ id: 'b', brands: ['chiquita'] }),
      testProduce({ id: 'c' }),
    ];
    expect(brandsInUse(items)).toEqual([
      { name: 'Chiquita', count: 2 },
      { name: 'Del Monte', count: 1 },
    ]);
    expect(items.filter((p) => meetsBrandFilter(p, 'CHIQUITA')).map((p) => p.id)).toEqual([
      'a',
      'b',
    ]);
    expect(items.filter((p) => meetsBrandFilter(p, NO_BRAND)).map((p) => p.id)).toEqual(['c']);
    expect(items.filter((p) => meetsBrandFilter(p, null))).toHaveLength(3);
  });

  it('finds items by brand or note', () => {
    const p = testProduce({ name: 'Banana', note: 'Ecuador', brands: ['Chiquita'] });
    expect(matchesProduceSearch(p, 'chiquita')).toBe(true);
    expect(matchesProduceSearch(p, 'ecuador')).toBe(true);
    expect(matchesProduceSearch(p, 'dole')).toBe(false);
  });

  it('says the note after the name, and takes it out of a typed name', () => {
    expect(produceName({ name: 'Lettuce Iceberg', note: 'California' })).toBe(
      'Lettuce Iceberg (California)',
    );
    expect(produceName({ name: 'Leek', note: '' })).toBe('Leek');
    expect(splitNameNote('Lettuce Iceberg (California)')).toEqual({
      name: 'Lettuce Iceberg',
      note: 'California',
    });
    expect(splitNameNote('Leek')).toBeNull();
    expect(splitNameNote('(California)')).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { testProduce } from '../../../testing/produce-service.mock';
import {
  type UsdaLine,
  latestSync,
  lineDetail,
  matchesUsdaSearch,
  quoteOf,
  rangeBefore,
  similarity,
  singular,
  suggestionsFor,
  toMarket,
} from './usda';

const line = (overrides: Partial<UsdaLine> = {}): UsdaLine => ({
  key: 'fruits~bananas~40-lb-cartons~costa-rica~green~',
  group: 'fruits',
  commodity: 'Bananas',
  variety: 'Green',
  package: '40 lb cartons',
  origin: 'Costa Rica',
  size: '',
  lo: [15, 16, null, 16],
  hi: [18, 18, null, 19],
  ...overrides,
});

describe('toMarket', () => {
  it('merges the reports on one calendar', () => {
    const market = toMarket([
      {
        dates: ['2026-12-15', '2026-12-16'],
        lines: [{ key: 'a', commodity: 'Bananas', group: 'fruits', lo: [15, 16], hi: [18, 19] }],
      },
      {
        dates: ['2026-12-14', '2026-12-16'],
        lines: [{ key: 'b', commodity: 'Basil', group: 'herbs', lo: [4, 5], hi: [4.5, 'x'] }],
      },
      undefined,
    ]);
    expect(market.dates).toEqual(['2026-12-14', '2026-12-15', '2026-12-16']);
    expect(market.reportDate).toBe('2026-12-16');
    const [bananas, basil] = market.lines;
    expect(bananas.lo).toEqual([null, 15, 16]);
    expect(basil.lo).toEqual([4, null, 5]);
    expect(basil.hi).toEqual([4.5, null, null]);
    expect(basil.group).toBe('herbs');
  });

  it('skips lines without key or name and is empty without documents', () => {
    expect(toMarket([{ dates: ['2026-12-16'], lines: [{ key: 'x' }, null] }]).lines).toEqual([]);
    expect(toMarket([]).reportDate).toBeNull();
  });
});

describe('quotes', () => {
  it('takes the last reported day and the change of its middle price', () => {
    expect(quoteOf(line())).toEqual({ at: 3, low: 16, high: 19, mid: 17.5, change: 0.5 });
    expect(quoteOf(line({ lo: [null, 10], hi: [null, 12] }))?.change).toBeNull();
    expect(quoteOf(line({ lo: [null], hi: [null] }))).toBeNull();
  });

  it('finds the range a week before the last day', () => {
    const dates = ['2026-12-01', '2026-12-08', '2026-12-09', '2026-12-16'];
    expect(rangeBefore(line(), dates, 7)).toEqual({ low: 16, high: 18 });
    expect(rangeBefore(line(), dates, 30)).toBeNull();
  });

  it('describes a line without empty parts', () => {
    expect(lineDetail(line({ size: '' }))).toBe('40 lb cartons · Costa Rica · Green');
  });
});

describe('search and pairing', () => {
  it('finds English names, Spanish names and plurals', () => {
    expect(matchesUsdaSearch(line(), 'banana')).toBe(true);
    expect(matchesUsdaSearch(line(), 'guineo costa')).toBe(true);
    expect(matchesUsdaSearch(line({ commodity: 'Avocados' }), 'aguacate')).toBe(true);
    expect(matchesUsdaSearch(line(), 'lime')).toBe(false);
    expect(singular('tomatoes')).toBe('tomato');
    expect(singular('cherries')).toBe('cherry');
  });

  it('suggests the items whose name looks like the commodity, best first', () => {
    const limes = line({ commodity: 'Limes', size: '200s', variety: 'Seedless Type' });
    const items = [
      testProduce({ id: 'l1', name: 'Lime', unit: '110/150 ct' }),
      testProduce({ id: 'l2', name: 'Lime', unit: '200 ct' }),
      testProduce({ id: 'le', name: 'Lemon', unit: '140 ct' }),
    ];
    expect(similarity(limes, items[1])).toBeGreaterThan(similarity(limes, items[0]));
    expect(suggestionsFor(limes, items).map((p) => p.id)).toEqual(['l2', 'l1']);
    expect(
      suggestionsFor(line({ commodity: 'Tomatoes, Cherry' }), [
        testProduce({ id: 't', name: 'Tomato', unit: '5x6' }),
      ]).length,
    ).toBe(1);
  });
});

describe('latestSync', () => {
  const at = (iso: string) => Date.parse(iso);

  it('is the last download of the day, with its margin', () => {
    // Wednesday
    expect(latestSync(at('2026-12-16T22:00:00Z'))).toBe(at('2026-12-16T21:45:00Z'));
    expect(latestSync(at('2026-12-16T20:00:00Z'))).toBe(at('2026-12-16T17:45:00Z'));
    expect(latestSync(at('2026-12-16T10:00:00Z'))).toBe(at('2026-12-15T21:45:00Z'));
  });

  it('skips the weekend', () => {
    // Sunday and Monday morning -> Friday afternoon
    expect(latestSync(at('2026-12-20T15:00:00Z'))).toBe(at('2026-12-18T21:45:00Z'));
    expect(latestSync(at('2026-12-21T09:00:00Z'))).toBe(at('2026-12-18T21:45:00Z'));
  });
});

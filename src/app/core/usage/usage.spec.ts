import { destinationOf, recordKindOf } from './destinations';
import {
  EMPTY_USAGE,
  HALF_LIFE_MS,
  RECENT_KEPT,
  addRecent,
  addVisit,
  cleanPath,
  parseUsage,
  rank,
  scoreAt,
} from './usage';

describe('usage', () => {
  it('halves a score every half-life', () => {
    expect(scoreAt({ score: 8, at: 0 }, HALF_LIFE_MS)).toBeCloseTo(4);
    expect(scoreAt(undefined, 0)).toBe(0);
  });

  it('counts a visit once within a minute', () => {
    let u = addVisit(EMPTY_USAGE, 'produce', 0);
    u = addVisit(u, 'produce', 30_000);
    expect(u.screens['produce']!.score).toBe(1);
    u = addVisit(u, 'produce', 90_000);
    expect(u.screens['produce']!.score).toBeCloseTo(2);
  });

  it('ranks by score and keeps the default order on ties', () => {
    let u = addVisit(EMPTY_USAGE, 'c', 0);
    u = addVisit(u, 'c', 120_000);
    u = addVisit(u, 'b', 0);
    expect(rank(u, ['a', 'b', 'c', 'd'], 120_000)).toEqual(['c', 'b', 'a', 'd']);
  });

  it('keeps one recent entry per path, newest first, and its name', () => {
    let u = addRecent(EMPTY_USAGE, { path: '/a', at: 1, title: 'A' });
    u = addRecent(u, { path: '/b', at: 2 });
    u = addRecent(u, { path: '/a', at: 3 });
    expect(u.recent).toEqual([
      { path: '/a', at: 3, title: 'A', detail: undefined },
      { path: '/b', at: 2, title: undefined, detail: undefined },
    ]);
    for (let i = 0; i < 20; i++) u = addRecent(u, { path: `/x${i}`, at: i });
    expect(u.recent.length).toBe(RECENT_KEPT);
  });

  it('reads stored data, ignoring what does not fit', () => {
    expect(parseUsage(null)).toEqual(EMPTY_USAGE);
    expect(parseUsage('{bad')).toEqual(EMPTY_USAGE);
    expect(
      parseUsage(
        JSON.stringify({ screens: { a: { score: 1, at: 2 }, b: 'x' }, recent: [{ path: 1 }] }),
      ),
    ).toEqual({ screens: { a: { score: 1, at: 2 } }, recent: [] });
  });

  it('cleans paths', () => {
    expect(cleanPath('/products/a?x=1#y')).toBe('/products/a');
    expect(cleanPath('/clients/')).toBe('/clients');
    expect(cleanPath('/')).toBe('/');
  });
});

describe('destinations', () => {
  it('matches the closest destination', () => {
    expect(destinationOf('/products/new')?.key).toBe('newProduct');
    expect(destinationOf('/products/abc')?.key).toBe('products');
    expect(destinationOf('/inventory/import')?.key).toBe('importSales');
    expect(destinationOf('/inventory/count')?.key).toBe('inventory');
    expect(destinationOf('/')).toBeNull();
    expect(destinationOf('/change-password')).toBeNull();
  });

  it('knows which paths are records', () => {
    expect(recordKindOf('/products/abc')).toBe('products');
    expect(recordKindOf('/clients/new')).toBeNull();
    expect(recordKindOf('/clients/import')).toBeNull();
    expect(recordKindOf('/produce')).toBeNull();
    expect(recordKindOf('/inventory/count')).toBeNull();
  });
});

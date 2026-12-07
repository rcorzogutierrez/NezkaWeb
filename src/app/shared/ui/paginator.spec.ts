import { clampPage, pageOf, pageSizeOf, pageSlice, pageWindow } from './paginator';

describe('paginator helpers', () => {
  it('reads page numbers and sizes from the URL, falling back to safe values', () => {
    expect(pageOf('3')).toBe(3);
    expect(pageOf(undefined)).toBe(1);
    expect(pageOf('-2')).toBe(1);
    expect(pageOf('abc')).toBe(1);
    expect(pageSizeOf('50')).toBe(50);
    expect(pageSizeOf('7')).toBe(25);
    expect(pageSizeOf(undefined)).toBe(25);
  });

  it('keeps the page inside the list', () => {
    expect(clampPage(9, 60, 25)).toBe(3);
    expect(clampPage(2, 0, 25)).toBe(1);
  });

  it('slices one page', () => {
    const list = Array.from({ length: 60 }, (_, i) => i + 1);
    expect(pageSlice(list, 1, 25)).toHaveLength(25);
    expect(pageSlice(list, 3, 25)).toEqual([51, 52, 53, 54, 55, 56, 57, 58, 59, 60]);
    expect(pageSlice(list, 99, 25)[0]).toBe(51);
  });

  it('shows at most seven page buttons, with gaps', () => {
    expect(pageWindow(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pageWindow(1, 20)).toEqual([1, 2, 3, 4, 5, null, 20]);
    expect(pageWindow(10, 20)).toEqual([1, null, 9, 10, 11, null, 20]);
    expect(pageWindow(20, 20)).toEqual([1, null, 16, 17, 18, 19, 20]);
    for (let p = 1; p <= 20; p++) expect(pageWindow(p, 20).length).toBeLessThanOrEqual(7);
  });
});

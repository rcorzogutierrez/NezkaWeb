import { testProduct } from '../../../testing/products-service.mock';
import { testLine } from '../../../testing/invoices-service.mock';
import { testProduce } from '../../../testing/produce-service.mock';
import {
  displayDate,
  groupLines,
  lineFromProduce,
  lineFromProduct,
  normalizeLines,
  toLine,
  isIsoDate,
  linkLines,
  longDate,
  todayIso,
  totals,
} from './estimate';

describe('estimate helpers', () => {
  it('reads and shows dates', () => {
    expect(todayIso(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2026-10-28')).toBe(true);
    expect(displayDate('2026-10-28', 'es')).toBe('28/10/2026');
    expect(displayDate('2026-10-28', 'en')).toBe('10/28/2026');
    expect(longDate('2026-10-28')).toBe('October 28, 2026');
  });

  it('copies a product into a line and stores boxes whole and prices in cents', () => {
    const line = lineFromProduct(testProduct({ pricePerBox: 24 }), 3);
    expect(line).toEqual(
      expect.objectContaining({ productId: 'mango', boxes: 3, kind: 'product' }),
    );
    const [clean] = normalizeLines([{ ...line, boxes: 2.6, pricePerBox: 24.005 }]);
    expect(clean).toMatchObject({ boxes: 3, pricePerBox: 24.01 });
    expect(totals([line])).toMatchObject({ items: 1, boxes: 3, total: 72 });
  });

  it('adds produce by its own unit and splits the totals by kind', () => {
    const lettuce = testProduce({
      id: 'l24',
      code: 'L24',
      name: 'Lettuce Iceberg',
      unit: '24 ct',
      price: 26,
    });
    const line = lineFromProduce(lettuce, 40);
    expect(line).toEqual(
      expect.objectContaining({
        kind: 'produce',
        produceId: 'l24',
        productId: '',
        ref: 'L24',
        size: '24 ct',
        boxes: 40,
        pricePerBox: 26,
        listPrice: 26,
      }),
    );
    const lines = [lineFromProduct(testProduct({ pricePerBox: 24 }), 2), line];
    expect(totals(lines)).toMatchObject({
      boxes: 42,
      total: 1088,
      nezka: { count: 1, quantity: 2, total: 48 },
      produce: { count: 1, quantity: 40, total: 1040 },
    });
    // Produce lines never look for a Nezka product to link to.
    expect(linkLines([line], [testProduct()])[0].productId).toBe('');
    expect(groupLines([{ line }, { line: lines[0] }]).map((g) => g.index)).toEqual([1, 0]);
    expect(toLine({ ...line }).kind).toBe('produce');
    expect(toLine({ description: 'old' }).kind).toBe('product');
  });

  it('rounds totals to cents', () => {
    expect(totals([{ boxes: 3, pricePerBox: 0.1 }]).total).toBe(0.3);
  });
});

describe('linkLines', () => {
  it('finds the product of a line saved without one, by ref or UPC and description', () => {
    const mango = testProduct({ id: 'mango', ref: '12', upc: '612789567096' });
    const lines = [testLine({ productId: '' })];
    expect(linkLines(lines, [mango])[0].productId).toBe('mango');
    const other = { ...lines[0], ref: '', description: 'Otro', upc: '' };
    expect(linkLines([other], [mango])[0].productId).toBe('');
    const kept = { ...lines[0], productId: 'p9' };
    expect(linkLines([kept], [mango])[0].productId).toBe('p9');
  });
});

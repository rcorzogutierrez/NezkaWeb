import {
  GRAMS_PER_POUND,
  convertWeight,
  formatWeight,
  lineGrams,
  unitGrams,
  weightTotals,
  withCatalogWeights,
} from './weight';

const line = (size: string, pack: string, boxes: number, extra = {}) => ({
  kind: 'product' as const,
  ref: 'R',
  description: 'D',
  size,
  pack,
  boxes,
  productId: '',
  ...extra,
});

describe('weight', () => {
  it('reads the weight of one unit from the size', () => {
    expect(unitGrams('28 OZ')).toBeCloseTo(793.787, 3);
    expect(unitGrams('250GR')).toBe(250);
    expect(unitGrams('2.72KG (96OZ)')).toBe(2720);
    expect(unitGrams('6.67OZ (189GR)')).toBe(189);
    expect(unitGrams('20LB')).toBe(20 * GRAMS_PER_POUND);
    expect(unitGrams('50 lbs')).toBe(50 * GRAMS_PER_POUND);
    expect(unitGrams('10GR X 12PC')).toBe(120);
  });

  it('does not guess liquids, sizes in centimetres or counts', () => {
    for (const size of ['946ML', '13.5 FL OZ (400ML)', '22.3CM', '8X8.25X3.50', '24 ct', '']) {
      expect(unitGrams(size)).toBeNull();
    }
  });

  it('multiplies by the pack and the boxes, and skips unclear packs', () => {
    expect(lineGrams(line('250GR', '24', 10))).toBe(60_000);
    expect(lineGrams(line('120GR', '4/24PC', 10))).toBeNull();
    expect(lineGrams({ ...line('50 lbs', '', 2), kind: 'produce' })).toBe(100 * GRAMS_PER_POUND);
  });

  it('prefers the weight per case typed on the product', () => {
    expect(lineGrams(line('946ML', '12', 4, { boxWeight: 25, boxWeightUnit: 'lb' }))).toBe(
      100 * GRAMS_PER_POUND,
    );
  });

  it('adds up kilos and pounds and lists what has no weight', () => {
    const t = weightTotals([
      line('250GR', '24', 10),
      line('946ML', '12', 5, { ref: '68', description: 'VINEGAR' }),
      line('946ML', '12', 0),
    ]);
    expect(t.kg).toBe(60);
    expect(t.lb).toBe(132.3);
    expect(t.missing).toEqual([{ ref: '68', description: 'VINEGAR' }]);
  });

  it('converts with exact factors', () => {
    const w = convertWeight(1, 'lb');
    expect(w.oz).toBe(16);
    expect(w.g).toBe(453.59237);
    expect(convertWeight(16, 'oz').lb).toBe(1);
    expect(formatWeight(convertWeight(1, 'kg').lb)).toBe('2.2');
  });

  it('takes the catalog weight for lines saved without one', () => {
    const catalog = new Map([['p1', { boxWeight: 10, boxWeightUnit: 'kg' as const }]]);
    const [a, b] = withCatalogWeights(
      [line('946ML', '12', 1, { productId: 'p1' }), line('946ML', '12', 1, { productId: 'p2' })],
      catalog,
    );
    expect(a).toMatchObject({ boxWeight: 10, boxWeightUnit: 'kg' });
    expect(b).not.toHaveProperty('boxWeight');
  });
});

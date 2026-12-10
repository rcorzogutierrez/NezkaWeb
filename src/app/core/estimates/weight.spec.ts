import {
  GRAMS_PER_POUND,
  convertWeight,
  formatWeight,
  grossBoxGrams,
  netBoxGrams,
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

  it('works out the net weight from size × pack, and skips unclear packs', () => {
    expect(netBoxGrams(line('250GR', '24', 10))).toBe(6000);
    expect(netBoxGrams(line('120GR', '4/24PC', 10))).toBeNull();
    expect(netBoxGrams({ ...line('50 lbs', '', 2), kind: 'produce' })).toBe(50 * GRAMS_PER_POUND);
  });

  it('prefers the net weight typed on the product', () => {
    expect(netBoxGrams(line('946ML', '12', 4, { netWeight: 11, netWeightUnit: 'kg' }))).toBe(
      11_000,
    );
  });

  it('never mixes gross and net', () => {
    const typedGross = line('250GR', '24', 1, { boxWeight: 16.05, boxWeightUnit: 'lb' });
    expect(grossBoxGrams(typedGross)).toBe(16.05 * GRAMS_PER_POUND);
    expect(netBoxGrams(typedGross)).toBe(6000);
    // No gross weight typed: it stays unknown even though the contents are known.
    expect(grossBoxGrams(line('250GR', '24', 1))).toBeNull();
    // Produce is sold by weight: a 50 lb sack weighs 50 lb.
    expect(grossBoxGrams({ ...line('50 lbs', '', 1), kind: 'produce' })).toBe(50 * GRAMS_PER_POUND);
  });

  it('adds up gross and net apart and lists what each one lacks', () => {
    const t = weightTotals([
      line('250GR', '24', 10),
      line('946ML', '12', 5, { ref: '68', description: 'VINEGAR', boxWeight: 25 }),
      line('946ML', '12', 0),
    ]);
    expect(t.net.kg).toBe(60);
    expect(t.net.lb).toBe(132.3);
    expect(t.net.missing).toEqual([{ ref: '68', description: 'VINEGAR' }]);
    expect(t.gross.lb).toBe(125);
    expect(t.gross.missing).toEqual([{ ref: 'R', description: 'D' }]);
  });

  it('adds up the volume of the boxes and lists those without a size', () => {
    const t = weightTotals([
      line('250GR', '24', 10, { boxLength: 12, boxWidth: 12, boxHeight: 12, boxDimUnit: 'in' }),
      line('250GR', '24', 2, { boxLength: 50, boxWidth: 40, boxHeight: 25, boxDimUnit: 'cm' }),
      line('946ML', '12', 3, { ref: '68', description: 'VINEGAR' }),
    ]);
    // 10 ft³ (0.283 m³) + 2 × 0.05 m³.
    expect(t.volume.ft3).toBe(13.5);
    expect(t.volume.m3).toBe(0.38);
    expect(t.volume.missing).toEqual([{ ref: '68', description: 'VINEGAR' }]);
  });

  it('converts with exact factors', () => {
    const w = convertWeight(1, 'lb');
    expect(w.oz).toBe(16);
    expect(w.g).toBe(453.59237);
    expect(convertWeight(16, 'oz').lb).toBe(1);
    expect(formatWeight(convertWeight(1, 'kg').lb)).toBe('2.2');
  });

  it('takes the catalog weights for lines saved without them, gross and net apart', () => {
    const catalog = new Map([
      [
        'p1',
        { boxWeight: 10, boxWeightUnit: 'kg' as const, netWeight: 0, netWeightUnit: 'lb' as const },
      ],
      [
        'p3',
        { boxWeight: 0, boxWeightUnit: 'lb' as const, netWeight: 8, netWeightUnit: 'lb' as const },
      ],
    ]);
    const [a, b, c] = withCatalogWeights(
      [
        line('946ML', '12', 1, { productId: 'p1' }),
        line('946ML', '12', 1, { productId: 'p2' }),
        line('946ML', '12', 1, { productId: 'p3' }),
      ],
      catalog,
    );
    expect(a).toMatchObject({ boxWeight: 10, boxWeightUnit: 'kg' });
    expect(a).not.toHaveProperty('netWeight');
    expect(b).not.toHaveProperty('boxWeight');
    expect(c).toMatchObject({ netWeight: 8 });
    expect(c).not.toHaveProperty('boxWeight');
  });
});

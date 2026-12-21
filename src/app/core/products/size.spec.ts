import { ozAsMillilitres, readSize, sizeConversions, sizeText, sortOutSizes } from './size';

describe('sizes', () => {
  it('reads one unit and normalises how it is written', () => {
    expect(readSize('250GR')).toEqual({ kind: 'one', value: 250, unit: 'g' });
    expect(readSize('28 OZ')).toEqual({ kind: 'one', value: 28, unit: 'oz' });
    expect(readSize('20LB')).toEqual({ kind: 'one', value: 20, unit: 'lb' });
    expect(readSize('946ML')).toEqual({ kind: 'one', value: 946, unit: 'ml' });
  });

  it('keeps the first of two units and checks the other one', () => {
    expect(readSize('3.52OZ (100GR)')).toMatchObject({ kind: 'two', value: 3.52, unit: 'oz' });
    expect(readSize('2.72KG (96OZ)')).toMatchObject({ kind: 'two', value: 2.72, unit: 'kg' });
    expect(readSize('13.5 FL OZ (400ML)')).toMatchObject({ kind: 'two', unit: 'fl oz' });
    expect(readSize('3.52OZ (150GR)')).toEqual({ kind: 'review', why: 'mismatch' });
  });

  it('leaves measures as text and the unclear ones for a person', () => {
    for (const m of ['11.5X6.5X21', '22.3CM', '70G 16”X1000', '8X8.25X3.50']) {
      expect(readSize(m)).toEqual({ kind: 'measure' });
    }
    expect(readSize('17.64 FL OZ (490GR)')).toEqual({ kind: 'review', why: 'mixed' });
    expect(readSize('10GR X 12PC')).toEqual({ kind: 'review', why: 'pieces' });
    expect(readSize('')).toEqual({ kind: 'review', why: 'empty' });
  });

  it('shows the other units with exact factors', () => {
    expect(sizeConversions(3.52, 'oz')).toBe('99.79 g · 0.22 lb');
    expect(sizeConversions(250, 'g')).toBe('8.82 oz · 0.551 lb');
    expect(sizeConversions(13.5, 'fl oz')).toBe('399.24 ml · 0.399 L');
    expect(sizeConversions(8.5, 'fl oz')).toBe('251.38 ml · 0.251 L');
  });

  it('reads ounces as fluid ounces for liquids, approximately', () => {
    expect(ozAsMillilitres(8.5, 'oz')).toBe('251.38 ml');
    expect(ozAsMillilitres(8.5, 'fl oz')).toBeNull();
    expect(ozAsMillilitres(250, 'g')).toBeNull();
    expect(sizeText(2.72, 'kg')).toBe('2.72 kg');
  });

  it('sorts out only the products saved without a unit', () => {
    const { changes, review } = sortOutSizes([
      { size: '6.67OZ (189GR)', sizeUnit: '' as const },
      { size: '250 g', sizeUnit: 'g' as const },
      { size: '9GR X 83PC', sizeUnit: '' as const },
    ]);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      kind: 'two',
      others: '189.09 g · 0.417 lb',
      size: '6.67 oz',
      sizeValue: 6.67,
      sizeUnit: 'oz',
      check: { worked: '189.09 g', written: '189 g' },
    });
    expect(review.map((r) => r.why)).toEqual(['pieces']);
  });
});

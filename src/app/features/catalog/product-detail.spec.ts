import { boxWeightLines, sizeOtherUnit } from './product-detail';

describe('product detail values', () => {
  it('shows the box weight with its conversion', () => {
    expect(boxWeightLines({ boxWeight: 26.5, boxWeightUnit: 'lb' })).toEqual({
      main: '26.5 lb',
      other: '12.02 kg',
    });
    expect(boxWeightLines({ boxWeight: 10, boxWeightUnit: 'kg' })?.other).toBe('22.05 lb');
    expect(boxWeightLines({ boxWeight: 0, boxWeightUnit: 'lb' })).toBeNull();
  });

  it('shows the size in its other unit only for weights and volumes', () => {
    expect(sizeOtherUnit({ sizeValue: 32, sizeUnit: 'oz' })).toBe('907.18 g');
    expect(sizeOtherUnit({ sizeValue: 0, sizeUnit: 'text' })).toBe('');
  });
});

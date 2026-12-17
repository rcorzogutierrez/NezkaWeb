import { testProduct } from '../../../testing/products-service.mock';
import { countMissing, dayPart, firstName } from './summary';

describe('countMissing', () => {
  it('counts active products that lack something', () => {
    const complete = testProduct({
      id: 'a',
      upc: '1',
      size: '32 oz',
      pack: '12',
      qtyPerPallet: '80',
      pricePerBox: 10,
      photoUrl: 'x',
      boxWeight: 20,
    });
    expect(
      countMissing([
        complete,
        testProduct({ id: 'b', upc: '' }),
        testProduct({ id: 'c', upc: '', active: false }),
      ]),
    ).toBe(1);
  });
});

describe('greeting helpers', () => {
  it('picks the part of the day', () => {
    expect([dayPart(8), dayPart(12), dayPart(18), dayPart(19)]).toEqual([
      'morning',
      'afternoon',
      'afternoon',
      'evening',
    ]);
  });

  it('uses the first name, or the email when there is none', () => {
    expect(firstName('Rafael Corzo', 'r@x.com')).toBe('Rafael');
    expect(firstName('  ', 'rafa@x.com')).toBe('rafa');
  });
});

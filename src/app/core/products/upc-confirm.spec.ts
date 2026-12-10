import { testProduct } from '../../../testing/products-service.mock';
import { pendingUpcConfirmations, validUpc } from './upc-confirm';

describe('UPC confirmation', () => {
  it('checks the last digit of UPC and EAN codes', () => {
    expect(validUpc('8935374801675')).toBe(true);
    expect(validUpc('012345678905')).toBe(true);
    expect(validUpc('0 12345-67890 5')).toBe(true);
    expect(validUpc('895374804119')).toBe(false);
    // Ref. 77 with the "3" the others have: that one adds up.
    expect(validUpc('8935374804119')).toBe(true);
    expect(validUpc('12345')).toBe(false);
  });

  it('lists products with a UPC whose notes still say it is to be confirmed, by Ref.', () => {
    const list = pendingUpcConfirmations([
      testProduct({ id: 'b', ref: '10', upc: '012345678905', notes: 'X\nUPC POR CONFIRMAR: …' }),
      testProduct({ id: 'a', ref: '9', upc: '1', notes: 'upc por confirmar' }),
      testProduct({ id: 'c', ref: '8', upc: '', notes: 'UPC POR CONFIRMAR' }),
      testProduct({ id: 'd', ref: '7', upc: '012345678905', notes: 'Bien' }),
    ]);
    expect(list.map((u) => [u.product.id, u.notes, u.suspicious])).toEqual([
      ['a', '', true],
      ['b', 'X', false],
    ]);
  });
});

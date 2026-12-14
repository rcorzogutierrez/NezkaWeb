import { testProduct } from '../../../testing/products-service.mock';
import { matchesProductSearch } from './product';
import { DOUBTFUL_CODES, SURE_CODES, pendingProductCodes } from './quickbooks-codes';

describe('QuickBooks codes of the products', () => {
  it('has 50 sure codes and 19 to decide, never the same Ref. twice', () => {
    expect(SURE_CODES).toHaveLength(50);
    expect(DOUBTFUL_CODES).toHaveLength(19);
    const refs = [...SURE_CODES.map(([ref]) => ref), ...DOUBTFUL_CODES.map((d) => d.ref)];
    expect(new Set(refs).size).toBe(refs.length);
  });

  it('matches by Ref. ("1" is "01"), skips products with a code and those set aside', () => {
    const { ready, choose } = pendingProductCodes(
      [
        testProduct({ id: 'a', ref: '1', description: 'Chicoticos' }),
        testProduct({ id: 'b', ref: '02', description: 'Plantain', code: 'MINE' }),
        testProduct({ id: 'c', ref: '05', description: 'Cassava' }),
        testProduct({ id: 'd', ref: '22', description: 'Limón' }),
        testProduct({ id: 'e', ref: '500', description: 'Nuevo' }),
      ],
      new Set(['d']),
    );
    expect(ready.map((r) => [r.product.id, r.code])).toEqual([['a', 'NCHTJ']]);
    expect(ready[0].name).toContain('CHICOTICOS');
    expect(choose.map((c) => [c.product.id, c.why, c.options.map((o) => o[0])])).toEqual([
      ['c', 'several', ['NCVC', 'NKYK']],
    ]);
  });

  it('finds a product by its code, in any case', () => {
    const p = testProduct({ ref: '01', description: 'Chicoticos', code: 'NCHTJ' });
    expect(matchesProductSearch(p, 'nchtj')).toBe(true);
    expect(matchesProductSearch(p, 'NCH')).toBe(true);
    expect(matchesProductSearch({ ...p, code: '' }, 'nchtj')).toBe(false);
  });
});

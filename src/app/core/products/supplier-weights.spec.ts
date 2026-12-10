import { emptyProduct, type Product } from './product';
import { pendingSupplierWeights } from './supplier-weights';

const product = (ref: string, extra: Partial<Product> = {}): Product => ({
  ...emptyProduct(),
  id: `p${ref}`,
  ref,
  description: `Product ${ref}`,
  photoPath: '',
  photoUrl: '',
  photoThumb: '',
  ...extra,
});

describe('pendingSupplierWeights', () => {
  it('offers the gross weight of the list to products of the list without one', () => {
    const [w] = pendingSupplierWeights([product('01'), product('999')]);
    expect(w).toMatchObject({ lb: 4.85, currentLb: null, weightChanges: true, inches: null });
    expect(w.product.ref).toBe('01');
  });

  it('matches "1" with "01"', () => {
    expect(pendingSupplierWeights([product('1')])).toHaveLength(1);
  });

  it('leaves out products whose weight and size already match, in any unit', () => {
    const kg = 4.85 * 0.45359237;
    expect(pendingSupplierWeights([product('01', { boxWeight: kg, boxWeightUnit: 'kg' })])).toEqual(
      [],
    );
    const cm = { boxLength: 49.53, boxWidth: 33.02, boxHeight: 21.59, boxDimUnit: 'cm' as const };
    expect(pendingSupplierWeights([product('02', { boxWeight: 13, ...cm })])).toEqual([]);
  });

  it('offers the case size of the list, and keeps a weight that already matches', () => {
    const [w] = pendingSupplierWeights([product('02', { boxWeight: 13 })]);
    expect(w).toMatchObject({ weightChanges: false, inches: [19.5, 13, 8.5], currentSize: null });
  });

  it('shows what changes for products with another weight', () => {
    const [w] = pendingSupplierWeights([product('01', { boxWeight: 5, boxWeightUnit: 'lb' })]);
    expect(w).toMatchObject({ lb: 4.85, currentLb: 5 });
  });
});

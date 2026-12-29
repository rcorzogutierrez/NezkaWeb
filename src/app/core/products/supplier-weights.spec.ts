import { NO_EXTRA_PHOTOS, emptyProduct, type Product } from './product';
import { pendingSupplierWeights, unmatchedSupplierRows } from './supplier-weights';

const product = (ref: string, extra: Partial<Product> = {}): Product => ({
  ...emptyProduct(),
  id: `p${ref}`,
  ref,
  description: `Product ${ref}`,
  photoPath: '',
  photoUrl: '',
  photoThumb: '',
  ...NO_EXTRA_PHOTOS,
  ...extra,
});

describe('pendingSupplierWeights', () => {
  it('offers the gross weight of the list to products of the list without one', () => {
    const [w] = pendingSupplierWeights([product('01'), product('999')]);
    expect(w).toMatchObject({ lb: 4.85, currentLb: null });
    expect(w.product.ref).toBe('01');
  });

  it('matches "1" with "01"', () => {
    expect(pendingSupplierWeights([product('1')])).toHaveLength(1);
  });

  it('leaves out products whose weight already matches, in any unit', () => {
    const kg = 4.85 * 0.45359237;
    expect(pendingSupplierWeights([product('01', { boxWeight: kg, boxWeightUnit: 'kg' })])).toEqual(
      [],
    );
  });

  it('shows what changes for products with another weight', () => {
    const [w] = pendingSupplierWeights([product('01', { boxWeight: 5, boxWeightUnit: 'lb' })]);
    expect(w).toMatchObject({ lb: 4.85, currentLb: 5 });
  });

  it('lists the rows to sort out by hand, with the Refs missing in the app', () => {
    const rows = unmatchedSupplierRows([product('01')]);
    expect(rows.find((r) => r.name === 'Ref. 01')).toBeUndefined();
    expect(rows).toContainEqual({ name: 'Ref. 02', lb: 13, reason: 'refNotFound' });
    expect(rows).toContainEqual({ name: 'PALLET DE JUGO', lb: 2927.6, reason: 'pallet' });
  });
});

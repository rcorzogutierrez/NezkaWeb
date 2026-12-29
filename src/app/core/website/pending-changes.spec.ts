import { testProduct } from '../../../testing/products-service.mock';
import { pendingChanges } from './pending-changes';
import { type Showcase, planShowcase } from './showcase';

describe('pendingChanges', () => {
  const mango = testProduct({ id: 'mango', ref: '12', description: 'Mango Pulp', pricePerBox: 24 });
  const guava = testProduct({
    id: 'guava',
    ref: '13',
    description: 'Guava Paste',
    size: '14 oz',
    pricePerBox: 30,
    photoUrl: 'https://x/guava.webp',
  });
  const jam = testProduct({ id: 'jam', ref: '14', description: 'Old Jam', pricePerBox: 9 });
  const published: Showcase = {
    items: planShowcase([mango, guava, jam], true).items,
    showPrices: true,
  };

  it('finds nothing when the products are as published', () => {
    expect(pendingChanges(published, [mango, guava, jam], true)).toEqual({
      changes: [],
      prices: null,
    });
  });

  it('says the product page changed when its texts, allergens or extra photos do', () => {
    const { changes } = pendingChanges(
      published,
      [{ ...mango, allergens: ['milk'] }, { ...guava, photoCaseUrl: 'https://x/c.webp' }, jam],
      true,
    );
    expect(changes).toEqual([
      { kind: 'changed', ref: '12', description: 'Mango Pulp', fields: [{ field: 'page' }] },
      { kind: 'changed', ref: '13', description: 'Guava Paste', fields: [{ field: 'page' }] },
    ]);
  });

  it('lists each published field that changed, with before and after', () => {
    const { changes } = pendingChanges(
      published,
      [
        { ...mango, pricePerBox: 26, notes: 'cost 18', upc: '012345678905' },
        {
          ...guava,
          size: '16 oz',
          qtyPerPallet: '80',
          description: 'Guava Paste Bar',
          photoUrl: '',
        },
        jam,
      ],
      true,
    );
    expect(changes).toEqual([
      {
        kind: 'changed',
        ref: '12',
        description: 'Mango Pulp',
        fields: [{ field: 'price', before: 24, after: 26 }],
      },
      {
        kind: 'changed',
        ref: '13',
        description: 'Guava Paste Bar',
        fields: [
          { field: 'description', before: 'Guava Paste', after: 'Guava Paste Bar' },
          { field: 'size', before: '14 oz', after: '16 oz' },
          { field: 'pallet', before: '', after: '80' },
          { field: 'photo', before: true, after: false },
        ],
      },
    ]);
  });

  it('ignores notes, UPC and costs', () => {
    const edited = { ...mango, notes: 'x', upc: '1', pricePerUnit: 3 };
    expect(pendingChanges(published, [edited, guava, jam], true).changes).toEqual([]);
  });

  it('says why a product comes in or leaves', () => {
    const fresh = testProduct({ id: 'new', ref: '20', description: 'Coconut Water' });
    const { changes } = pendingChanges(
      published,
      [{ ...guava, active: false }, { ...jam, description: '' }, fresh],
      true,
    );
    expect(changes).toEqual([
      { kind: 'added', ref: '20', description: 'Coconut Water' },
      { kind: 'removed', ref: '12', description: 'Mango Pulp', reason: 'gone' },
      { kind: 'removed', ref: '13', description: 'Guava Paste', reason: 'inactive' },
      { kind: 'removed', ref: '14', description: 'Old Jam', reason: 'incomplete' },
    ]);
  });

  it('shows a new Ref. on the same product as one change', () => {
    const { changes } = pendingChanges(published, [{ ...mango, ref: '15' }, guava, jam], true);
    expect(changes).toEqual([
      {
        kind: 'changed',
        ref: '15',
        description: 'Mango Pulp',
        fields: [{ field: 'ref', before: '12', after: '15' }],
      },
    ]);
  });

  it('turns prices on or off as one line, not one per product', () => {
    expect(pendingChanges(published, [mango, guava, jam], false)).toEqual({
      changes: [],
      prices: 'hidden',
    });
  });
});

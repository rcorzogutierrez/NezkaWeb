import { testProduct } from '../../../testing/products-service.mock';
import { planShowcase, toShowcase } from './showcase';

describe('planShowcase', () => {
  const products = [
    testProduct({
      id: 'b',
      ref: '10',
      description: 'Guava Paste',
      pricePerBox: 30.456,
      upc: '012345678905',
      notes: 'cost 18',
      qtyPerPallet: '80',
    }),
    testProduct({
      id: 'a',
      ref: '2',
      description: 'Mango Pulp',
      size: '14 oz',
      pack: '24',
      pricePerBox: 24,
    }),
    testProduct({ id: 'c', ref: '3', description: 'Old Jam', active: false, pricePerBox: 9 }),
    testProduct({ id: 'd', ref: '', description: 'No ref', pricePerBox: 9 }),
    testProduct({ id: 'e', ref: '2', description: 'Same ref', pricePerBox: 9 }),
    testProduct({ id: 'f', ref: '11', description: 'Coconut Water', pricePerBox: 0 }),
  ];

  it('keeps active products with a Ref., in catalog order, with only public fields', () => {
    const plan = planShowcase(products, true);
    expect(plan.items).toEqual([
      {
        ref: '2',
        description: 'Mango Pulp',
        size: '14 oz',
        pack: '24',
        pallet: '',
        photoUrl: '',
        price: 24,
      },
      {
        ref: '10',
        description: 'Guava Paste',
        size: '',
        pack: '',
        pallet: '80',
        photoUrl: '',
        price: 30.46,
      },
      { ref: '11', description: 'Coconut Water', size: '', pack: '', pallet: '', photoUrl: '' },
    ]);
    expect(JSON.stringify(plan.items)).not.toMatch(/cost|012345678905/);
    expect(plan.withoutPrice).toBe(1);
    expect(Object.fromEntries(plan.skipped)).toEqual({ inactive: 1, noRef: 1, duplicateRef: 1 });
  });

  it('adds what the product page shows only when it has something', () => {
    const plan = planShowcase(
      [
        testProduct({
          ref: '62',
          description: 'Nezka Wafer Strawberry',
          webDescriptionEs: ' Wafer de fresa. ',
          webDescriptionEn: 'Strawberry wafer.',
          ingredients: 'Harina de trigo, azúcar.',
          allergens: ['soy', 'milk', 'wheat'],
          photoBackPath: 'products/x/b.webp',
          photoBackUrl: 'https://x/b.webp',
          notes: 'interno',
        }),
        testProduct({ id: 'n', ref: '63', description: 'Plain' }),
      ],
      false,
    );
    expect(plan.items[0]).toEqual({
      ref: '62',
      description: 'Nezka Wafer Strawberry',
      size: '',
      pack: '',
      pallet: '',
      photoUrl: '',
      descriptionEs: 'Wafer de fresa.',
      descriptionEn: 'Strawberry wafer.',
      ingredients: 'Harina de trigo, azúcar.',
      allergens: ['milk', 'wheat', 'soy'],
      photoBackUrl: 'https://x/b.webp',
    });
    expect(JSON.stringify(plan.items)).not.toMatch(/interno|products\/x/);
    expect(Object.keys(plan.items[1])).toEqual([
      'ref',
      'description',
      'size',
      'pack',
      'pallet',
      'photoUrl',
    ]);
  });

  it('leaves every price out when prices are hidden', () => {
    const plan = planShowcase(products, false);
    expect(plan.items.some((i) => 'price' in i)).toBe(false);
    expect(plan.withoutPrice).toBe(0);
  });
});

describe('toShowcase', () => {
  it('drops malformed entries and bad prices', () => {
    const s = toShowcase({
      showPrices: true,
      items: [
        { ref: '1', description: 'A', price: 5, pallet: '60' },
        { ref: '' },
        'x',
        { ref: '2', price: -1, pallet: 7 },
      ],
    });
    expect(s.showPrices).toBe(true);
    expect(s.items).toEqual([
      { ref: '1', description: 'A', size: '', pack: '', pallet: '60', photoUrl: '', price: 5 },
      { ref: '2', description: '', size: '', pack: '', pallet: '', photoUrl: '' },
    ]);
  });

  it('reads the product page fields and drops unknown allergens', () => {
    const s = toShowcase({
      items: [
        {
          ref: '62',
          descriptionEs: 'Wafer',
          ingredients: 3,
          allergens: ['wheat', 'gluten', 'milk'],
          photoCaseUrl: 'https://x/c.webp',
        },
      ],
    });
    expect(s.items[0]).toEqual({
      ref: '62',
      description: '',
      size: '',
      pack: '',
      pallet: '',
      photoUrl: '',
      descriptionEs: 'Wafer',
      allergens: ['milk', 'wheat'],
      photoCaseUrl: 'https://x/c.webp',
    });
  });
});

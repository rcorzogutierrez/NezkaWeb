import { NO_EXTRA_PHOTOS, emptyProduct, type Product } from './product';
import {
  canonicalCategory,
  categoryCounts,
  categoryNames,
  categoryPdfName,
  groupByCategory,
  matchesCategory,
  pendingCategories,
} from './category';

const product = (ref: string, category = ''): Product => ({
  ...emptyProduct(),
  id: `p${ref}`,
  ref,
  description: `Product ${ref}`,
  category,
  photoPath: '',
  photoUrl: '',
  photoThumb: '',
  ...NO_EXTRA_PHOTOS,
});

describe('categories', () => {
  it('lists the approved categories and the ones products use, once each, in order', () => {
    const names = categoryNames([product('1', 'Congelados'), product('2', 'galletas')]);
    expect(names).toEqual([
      'Bebidas',
      'Cereales',
      'Congelados',
      'Desechables y empaques',
      'Despensa',
      'Dulces y postres',
      'Galletas',
      'Lácteos',
      'Snacks y chips',
    ]);
  });

  it('spells a typed name like the one already in the list', () => {
    expect(canonicalCategory('  lacteos ', categoryNames([]))).toBe('Lácteos');
    expect(canonicalCategory('Frozen  food', categoryNames([]))).toBe('Frozen food');
  });

  it('filters by name ignoring capitals and accents, or the products without one', () => {
    expect(matchesCategory(product('1', 'Lácteos'), 'lacteos')).toBe(true);
    expect(matchesCategory(product('1', 'Lácteos'), 'Bebidas')).toBe(false);
    expect(matchesCategory(product('1'), 'none')).toBe(true);
    expect(matchesCategory(product('1', 'Bebidas'), '')).toBe(true);
  });

  it('counts the products of each category', () => {
    const counts = categoryCounts([product('1', 'Bebidas'), product('2', 'bebidas'), product('3')]);
    expect(counts.get('bebidas')).toBe(2);
    expect(counts.get('none')).toBe(1);
  });

  it('suggests the approved category to Refs 01 to 103 that have none', () => {
    const pending = pendingCategories([
      product('1'),
      product('07'),
      product('103'),
      product('104'),
      product('18', 'Otra'),
    ]);
    expect(pending.map((p) => [p.product.ref, p.category])).toEqual([
      ['1', 'Snacks y chips'],
      ['07', 'Lácteos'],
      ['103', 'Despensa'],
    ]);
  });

  it('suggests one category for each of Refs 01 to 103', () => {
    const all = Array.from({ length: 103 }, (_, i) => product(String(i + 1).padStart(2, '0')));
    expect(pendingCategories(all)).toHaveLength(103);
  });

  it('groups for the PDF under English titles, products without one last', () => {
    const groups = groupByCategory([
      product('1', 'Snacks y chips'),
      product('2'),
      product('3', 'Bebidas'),
      product('4', 'Congelados'),
      product('5', 'bebidas'),
    ]);
    expect(groups.map((g) => [g.title, g.items.map((p) => p.ref)])).toEqual([
      ['Beverages', ['3', '5']],
      ['Congelados', ['4']],
      ['Snacks & Chips', ['1']],
      ['Other', ['2']],
    ]);
    expect(categoryPdfName('Lácteos')).toBe('Dairy');
  });

  it('groups under the names it is given, such as the Spanish ones of the costs sheet', () => {
    const groups = groupByCategory(
      [product('1', 'Bebidas'), product('2'), product('3', 'bebidas')],
      (c) => c || 'Sin categoría',
    );
    expect(groups.map((g) => [g.title, g.items.map((p) => p.ref)])).toEqual([
      ['Bebidas', ['1', '3']],
      ['Sin categoría', ['2']],
    ]);
  });
});

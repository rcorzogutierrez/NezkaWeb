import { jsPDF } from 'jspdf';
import { testProduct } from '../../../testing/products-service.mock';
import { es } from '../i18n/messages.es';
import { boxWeight, costSheetFileName, drawCostSheet, itemWeight } from './cost-sheet';

describe('costs and weights sheet', () => {
  const brand = { logo: null, mascots: null };

  it('shows the size of one item with its conversion, or as typed', () => {
    expect(itemWeight(testProduct({ size: '6 oz', sizeValue: 6, sizeUnit: 'oz' }))).toEqual({
      main: '6 oz',
      other: '170.1 g',
    });
    expect(itemWeight(testProduct({ size: '290 ml', sizeValue: 290, sizeUnit: 'ml' }))).toEqual({
      main: '290 ml',
      other: '9.81 fl oz',
    });
    expect(itemWeight(testProduct({ size: '11.5X6.5X21', sizeUnit: 'text' }))).toEqual({
      main: '11.5X6.5X21',
      other: '',
    });
    expect(itemWeight(testProduct({ size: '', sizeValue: 0, sizeUnit: '' }))).toEqual({
      main: '',
      other: '',
    });
  });

  it('shows the gross box weight in lb and kg', () => {
    expect(boxWeight(testProduct({ boxWeight: 16.05, boxWeightUnit: 'lb' }))).toEqual({
      main: '16.05 lb',
      other: '7.28 kg',
    });
    expect(boxWeight(testProduct({ boxWeight: 10, boxWeightUnit: 'kg' }))).toEqual({
      main: '10 kg',
      other: '22.05 lb',
    });
    expect(boxWeight(testProduct({ boxWeight: 0 })).main).toBe('');
  });

  it('fits about fifty products on a page and numbers the pages', () => {
    const products = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        testProduct({
          id: `p${i}`,
          ref: String(i + 1),
          description: `Item ${i}`,
          category: 'Galletas',
        }),
      );
    const input = {
      costs: new Map([['p0', 12.4]]),
      when: '21 de diciembre de 2026 · 9:10 a. m.',
      scope: 'Todas las categorías · 40 productos',
      categoryName: (c: string) => c || 'Sin categoría',
      text: es.products.costSheet,
    };
    expect(
      drawCostSheet(
        new jsPDF({ unit: 'pt', format: 'letter' }),
        { ...input, products: products(40) },
        brand,
      ),
    ).toBe(1);
    const doc = new jsPDF({ unit: 'pt', format: 'letter' });
    expect(drawCostSheet(doc, { ...input, products: products(80) }, brand)).toBe(2);
    expect(doc.getNumberOfPages()).toBe(2);
  });

  it('prints the cost of each box, and "—" when a product has none', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'letter' });
    const text = vi.spyOn(doc, 'text');
    drawCostSheet(
      doc,
      {
        products: [
          testProduct({ id: 'a', ref: '1', description: 'With cost', pricePerBox: 20 }),
          testProduct({ id: 'b', ref: '2', description: 'Without cost', pricePerBox: 20 }),
        ],
        costs: new Map([['a', 12.4]]),
        when: '21 de diciembre de 2026',
        scope: 'Todas las categorías',
        categoryName: (c: string) => c || 'Sin categoría',
        text: es.products.costSheet,
      },
      brand,
    );
    const printed = text.mock.calls.map(([t]) => (Array.isArray(t) ? t.join(' ') : String(t)));
    const row = (name: string) => printed.slice(printed.indexOf(name), printed.indexOf(name) + 8);
    expect(row('With cost')).toContain('$12.40');
    expect(row('Without cost')).not.toContain('$12.40');
    expect(row('Without cost').filter((t) => t === '$20.00')).toHaveLength(1);
    expect(row('Without cost')).toContain('—');
  });

  it('names the file in the app language', () => {
    expect(costSheetFileName('2026-12-21', 'es')).toBe('Costos_y_pesos_2026-12-21.pdf');
    expect(costSheetFileName('2026-12-21', 'en')).toBe('Costs_and_weights_2026-12-21.pdf');
  });
});

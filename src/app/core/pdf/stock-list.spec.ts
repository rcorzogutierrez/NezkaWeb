import { jsPDF } from 'jspdf';
import { testProduce } from '../../../testing/produce-service.mock';
import { type StockRow, stockLevel } from '../inventory/inventory';
import type { Produce } from '../produce/produce';
import { drawStockList, stockListFileName, stockListGroups, stockListScope } from './stock-list';

function row(item: Produce, qty: number | null, min: number | null = null): StockRow {
  const stock =
    qty === null ? undefined : { id: item.id, qty, min, lastInAt: null, countedAt: null };
  return { item, stock, level: stockLevel(stock) };
}

describe('stock list PDF', () => {
  const brand = { logo: null, mascots: null };
  const input = { date: '2026-12-14', time: '11:54 AM', scope: '' };

  it('groups the rows by kind of produce, keeping their order inside each group', () => {
    const rows = [
      row(testProduce({ id: 't', name: 'Tomato', category: 'vegetables' }), 0),
      row(testProduce({ id: 'm', name: 'Mango', category: 'fruits' }), 3),
      row(testProduce({ id: 'c', name: 'Celery', category: 'vegetables' }), 5),
      row(testProduce({ id: 'b', name: 'Banana', category: 'fruits' }), 1),
    ];
    const groups = stockListGroups(rows);
    expect(groups.map((g) => g.category)).toEqual(['fruits', 'vegetables']);
    expect(groups[0].rows.map((r) => r.item.name)).toEqual(['Mango', 'Banana']);
    expect(groups[1].rows.map((r) => r.item.name)).toEqual(['Tomato', 'Celery']);
  });

  it('fits a short list on one page', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'letter' });
    const rows = [row(testProduce(), 4, 2), row(testProduce({ id: 'x', name: 'Lime' }), null)];
    expect(drawStockList(doc, { ...input, rows }, brand)).toBe(1);
  });

  it('fits about a hundred items on a page, in two columns', () => {
    const items = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        row(testProduce({ id: `i${i}`, name: `Item ${i}` }), i % 4, 2),
      );
    expect(
      drawStockList(
        new jsPDF({ unit: 'pt', format: 'letter' }),
        { ...input, rows: items(90) },
        brand,
      ),
    ).toBe(1);
    const doc = new jsPDF({ unit: 'pt', format: 'letter' });
    expect(drawStockList(doc, { ...input, rows: items(150) }, brand)).toBe(2);
    expect(doc.getNumberOfPages()).toBe(2);
  });

  it('says in English what the screen was narrowed to', () => {
    expect(stockListScope('all', null, '  ')).toBe('');
    expect(stockListScope('roots', 'low', ' man ')).toBe(
      'Potatoes, roots & onions · Low stock · Search: man',
    );
  });

  it('names the file with the date', () => {
    expect(stockListFileName('2026-12-14')).toBe('Inventory_Elpidio_Jr_2026-12-14.pdf');
  });
});

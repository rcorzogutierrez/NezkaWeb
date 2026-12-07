import { jsPDF } from 'jspdf';
import { testProduce } from '../../../testing/produce-service.mock';
import { drawPriceList } from './price-list';

describe('drawPriceList', () => {
  const brand = { logo: null, mascots: null };

  it('fits a short list on one page', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'letter' });
    const items = [testProduce(), testProduce({ id: 'p', name: 'Papaya', category: 'fruits' })];
    expect(drawPriceList(doc, { items, date: '2026-12-07' }, brand)).toBe(1);
  });

  it('flows a long list into the second column and onto more pages', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'letter' });
    const items = Array.from({ length: 140 }, (_, i) =>
      testProduce({ id: `i${i}`, name: `Item ${i}`, price: i % 3 ? 10 : null }),
    );
    expect(drawPriceList(doc, { items, date: '2026-12-07' }, brand)).toBe(2);
    expect(doc.getNumberOfPages()).toBe(2);
  });
});

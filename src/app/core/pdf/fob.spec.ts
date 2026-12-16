import { jsPDF } from 'jspdf';
import { testLine, testInvoice } from '../../../testing/invoices-service.mock';
import { testProduct } from '../../../testing/products-service.mock';
import type { Estimate } from '../estimates/estimate';
import { drawCatalog } from './catalog';
import { drawProforma } from './proforma';
import { drawSimpleProforma } from './proforma-simple';

/** Every text drawn on the document, in order. */
function written(draw: (doc: jsPDF) => void): string[] {
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const texts: string[] = [];
  const original = doc.text.bind(doc) as (...args: unknown[]) => jsPDF;
  vi.spyOn(doc, 'text').mockImplementation(((...args: unknown[]) => {
    const value = args[0] as string | string[];
    texts.push(...(Array.isArray(value) ? value : [value]));
    return original(...args);
  }) as typeof doc.text);
  draw(doc);
  return texts;
}

const brand = { logo: null, mascots: null };
const FOB = 'Prices FOB Miami, FL. Delivery not included.';

function asEstimate(lines = [testLine()]): Estimate {
  const invoice = testInvoice({ lines });
  return { ...invoice, status: 'accepted' } as unknown as Estimate;
}

describe('FOB prices on the PDFs', () => {
  const catalog = (showPrices: boolean) =>
    written((doc) =>
      drawCatalog(
        doc,
        {
          products: [testProduct({ pricePerBox: 24 })],
          showPrices,
          date: '2026-12-16',
          photos: new Map(),
        },
        brand,
      ),
    );

  it('marks the catalog prices FOB, with the note in the footer', () => {
    const texts = catalog(true);
    expect(texts.filter((t) => t === 'FOB PRICE')).toHaveLength(2);
    expect(texts).toContain(FOB);
  });

  it('says nothing about FOB in a catalog without prices', () => {
    const texts = catalog(false);
    expect(texts.some((t) => t.includes('FOB'))).toBe(false);
  });

  it('marks the invoice prices FOB in both layouts', () => {
    const input = { estimate: asEstimate(), client: null, photos: new Map() };
    const full = written((doc) => drawProforma(doc, input, brand));
    expect(full).toContain('FOB PRICE');
    expect(full).toContain(FOB);
    const simple = written((doc) => drawSimpleProforma(doc, input, brand));
    expect(simple).toContain('FOB Rate');
    expect(simple).toContain(FOB);
  });

  it('names Nezka when the invoice also carries produce, and leaves produce-only ones alone', () => {
    const produce = testLine({ kind: 'produce', productId: '', produceId: 'mango', ref: 'MAN' });
    const mixed = { estimate: asEstimate([testLine(), produce]), client: null, photos: new Map() };
    const simple = written((doc) => drawSimpleProforma(doc, mixed, brand));
    expect(simple).toContain('Rate');
    expect(simple).not.toContain('FOB Rate');
    expect(simple).toContain('Nezka prices FOB Miami, FL. Delivery not included.');

    const fresh = { estimate: asEstimate([produce]), client: null, photos: new Map() };
    for (const draw of [drawProforma, drawSimpleProforma]) {
      const texts = written((doc) => draw(doc, fresh, brand));
      expect(texts.some((t) => t.includes('FOB'))).toBe(false);
    }
  });
});

import { testInvoice, testLine } from '../../../testing/invoices-service.mock';
import {
  dueFromTerms,
  invoiceFileName,
  isValidInvoiceNumber,
  matchesInvoiceSearch,
  newInvoiceData,
  normalizeInvoice,
  nextInvoiceNumber,
  toInvoice,
} from './invoice';

describe('invoice helpers', () => {
  it('continues the company series after 121285', () => {
    expect(nextInvoiceNumber([])).toBe('121286');
    expect(nextInvoiceNumber(['121286', '121290', 'old'])).toBe('121291');
    expect(isValidInvoiceNumber('121286')).toBe(true);
    expect(isValidInvoiceNumber('PF-1')).toBe(false);
  });

  it('works out the due date from Net terms', () => {
    expect(dueFromTerms('2026-12-07', 'Net 15')).toBe('2026-12-22');
    expect(dueFromTerms('2026-12-20', 'net 21')).toBe('2027-01-10');
    expect(dueFromTerms('2026-12-07', 'COD')).toBeNull();
  });

  it('starts a new invoice today, Net 15, and stores it trimmed with prices in cents', () => {
    const blank = newInvoiceData('2026-12-07');
    expect(blank).toMatchObject({ terms: 'Net 15', dueDate: '2026-12-22', status: 'open' });
    const clean = normalizeInvoice({
      ...blank,
      clientId: 'tree',
      poNumber: ' 4471 ',
      lines: [testLine({ pricePerBox: 24.004 })],
    });
    expect(clean.poNumber).toBe('4471');
    expect(clean.lines[0].pricePerBox).toBe(24);
  });

  it('reads documents defensively and searches them', () => {
    const inv = toInvoice('121300', { status: 'weird', lines: [{ boxes: 2, pricePerBox: 3 }] });
    expect(inv).toMatchObject({ number: '121300', status: 'open', total: 6, totalBoxes: 2 });
    const full = testInvoice({ poNumber: '4471' });
    expect(matchesInvoiceSearch(full, '4471')).toBe(true);
    expect(matchesInvoiceSearch(full, 'tree 121286')).toBe(true);
    expect(matchesInvoiceSearch(full, 'nothing')).toBe(false);
    expect(invoiceFileName(full)).toBe('Invoice_121286_Tree Logistics.pdf');
  });
});

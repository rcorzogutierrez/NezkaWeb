import { testEstimate } from '../../../testing/estimates-service.mock';
import { testInvoice } from '../../../testing/invoices-service.mock';
import {
  dueFromTerms,
  invoiceFileName,
  invoiceFromEstimate,
  isValidInvoiceNumber,
  matchesInvoiceSearch,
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

  it('copies the client and lines of the estimate, Net 15 by default', () => {
    const e = testEstimate({ id: 'e9', number: 'PF-2026-1042', status: 'accepted' });
    const inv = invoiceFromEstimate(e, '121286', '2026-12-07');
    expect(inv).toMatchObject({
      number: '121286',
      estimateId: 'e9',
      estimateNumber: 'PF-2026-1042',
      clientId: e.clientId,
      terms: 'Net 15',
      dueDate: '2026-12-22',
      status: 'open',
      total: e.total,
    });
    expect(inv.lines).toHaveLength(e.lines.length);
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

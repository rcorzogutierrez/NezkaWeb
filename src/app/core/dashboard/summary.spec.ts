import { testInvoice } from '../../../testing/invoices-service.mock';
import { testProduct } from '../../../testing/products-service.mock';
import { dayPart, firstName, isOverdue, summarize } from './summary';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-14T12:00:00Z');
const at = (ms: number) => ({ toMillis: () => ms }) as never;

describe('summarize', () => {
  const complete = {
    upc: '1',
    size: '1',
    pack: '1',
    qtyPerPallet: '1',
    pricePerBox: 5,
    photoUrl: 'x',
    boxWeight: 1,
  };
  const products = [
    testProduct({ id: 'old', createdAt: at(NOW - 90 * DAY), ...complete }),
    testProduct({ id: 'new', createdAt: at(NOW - 2 * DAY) }),
    testProduct({ id: 'newer', createdAt: at(NOW - DAY), ...complete }),
    testProduct({ id: 'gone', createdAt: at(NOW), active: false }),
  ];
  // Newest first, as the service gives them.
  const invoices = [
    testInvoice({
      id: '5',
      clientId: 'tree',
      date: '2026-12-12',
      dueDate: '2026-12-27',
      total: 4420,
    }),
    testInvoice({
      id: '4',
      clientId: 'cafe',
      clientName: 'Café Habana',
      date: '2026-12-11',
      status: 'paid',
      total: 720,
    }),
    testInvoice({
      id: '3',
      clientId: 'sedano',
      clientName: "Sedano's",
      date: '2026-11-25',
      dueDate: '2026-12-10',
      total: 7320,
    }),
    testInvoice({
      id: '2',
      clientId: 'cafe',
      clientName: 'Café Habana',
      date: '2026-11-20',
      dueDate: '2026-12-05',
      total: 100,
    }),
    testInvoice({ id: '1', clientId: 'tree', date: '2025-12-01', status: 'paid', total: 999 }),
  ];
  const s = summarize(products, invoices, '2026-12-14', NOW);

  it('adds up what is still to collect and what is overdue', () => {
    expect(s.receivable).toEqual({ total: 11840, count: 3 });
    expect(s.overdue.total).toBe(7420);
    expect(s.overdue.count).toBe(2);
    expect(s.overdue.oldest?.invoice.id).toBe('2');
    expect(s.overdue.oldest?.days).toBe(9);
  });

  it('sums the month and the year, and what was collected', () => {
    expect(s.month).toEqual({ total: 5140, count: 2 });
    expect(s.year).toEqual({ total: 12560, count: 4 });
    expect(s.paidYear).toBe(720);
  });

  it('ranks clients by amount invoiced in the year', () => {
    expect(s.topClients.map((c) => [c.name, c.total, c.invoices, c.share])).toEqual([
      ["Sedano's", 7320, 1, 1],
      ['Tree Logistics', 4420, 1, 4420 / 7320],
      ['Café Habana', 820, 2, 820 / 7320],
    ]);
  });

  it('marks overdue invoices among the latest ones', () => {
    expect(s.recent.map((r) => [r.invoice.id, r.overdue])).toEqual([
      ['5', false],
      ['4', false],
      ['3', true],
      ['2', true],
      ['1', false],
    ]);
  });

  it('only counts active products, and only recent ones as new', () => {
    expect(s.missingData).toBe(1);
    expect(s.newProducts.map((p) => p.id)).toEqual(['newer', 'new']);
  });

  it('shows nothing when there is nothing', () => {
    const empty = summarize([], [], '2026-12-14', NOW);
    expect(empty.receivable).toEqual({ total: 0, count: 0 });
    expect(empty.overdue.oldest).toBeNull();
    expect(empty.topClients).toEqual([]);
  });
});

describe('isOverdue', () => {
  it('is open with a due date before today', () => {
    expect(isOverdue(testInvoice({ dueDate: '2026-12-13' }), '2026-12-14')).toBe(true);
    expect(isOverdue(testInvoice({ dueDate: '2026-12-14' }), '2026-12-14')).toBe(false);
    expect(isOverdue(testInvoice({ dueDate: '2026-12-01', status: 'paid' }), '2026-12-14')).toBe(
      false,
    );
  });
});

describe('greeting helpers', () => {
  it('picks the part of the day', () => {
    expect([dayPart(8), dayPart(12), dayPart(18), dayPart(19)]).toEqual([
      'morning',
      'afternoon',
      'afternoon',
      'evening',
    ]);
  });

  it('uses the first name, or the email when there is none', () => {
    expect(firstName('Rafael Corzo', 'r@x.com')).toBe('Rafael');
    expect(firstName('  ', 'rafa@x.com')).toBe('rafa');
  });
});

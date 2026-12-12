import { testProduce } from '../../../testing/produce-service.mock';
import {
  SalesFileError,
  groupByItem,
  lineKey,
  matchItem,
  parseDay,
  parseNumber,
  parseSalesRows,
  reportSpan,
} from './qb-sales';

/** "Sales by Item Detail" as QuickBooks Desktop exports it: items are headings, not a column. */
const DESKTOP: string[][] = [
  ['', '', 'Elpidio Jr. Produce Co.'],
  ['', '', 'Sales by Item Detail'],
  ['', '', 'December 11, 2026'],
  ['', '', 'Type', 'Date', 'Num', 'Memo', 'Name', 'Qty', 'Sales Price', 'Amount', 'Balance'],
  ['Inventory', '', '', '', '', '', '', '', '', '', ''],
  ['', 'Produce:L24', '', '', '', '', '', '', '', '', ''],
  ['', '', 'Invoice', '12/11/2026', '121301', 'Lime 200ct', 'La Fe', '6', '31.00', '186.00', ''],
  [
    '',
    '',
    'Invoice',
    '12/11/2026',
    '121304',
    'Lime 200ct',
    'El Bodegón',
    '2',
    '31.00',
    '62.00',
    '',
  ],
  [
    '',
    '',
    'Invoice',
    '12/11/2026',
    '121304',
    'Lime 200ct',
    'El Bodegón',
    '1',
    '31.00',
    '31.00',
    '',
  ],
  ['', 'Total Produce:L24', '', '', '', '', '', '9', '', '279.00', ''],
  ['', 'Banana', '', '', '', '', '', '', '', '', ''],
  ['', '', 'Invoice', '12/11/2026', '121304', '', 'El Bodegón', '9', '22.50', '202.50', ''],
  ['', '', 'Credit Memo', '12/10/2026', '121297', '', 'La Fe', '(2)', '22.50', '-45.00', ''],
  ['', 'Total Banana', '', '', '', '', '', '7', '', '157.50', ''],
  ['Total Inventory', '', '', '', '', '', '', '16', '', '436.50', ''],
  ['TOTAL', '', '', '', '', '', '', '16', '', '436.50', ''],
];

describe('parseSalesRows', () => {
  it('reads the Desktop report, with items as headings and lines of one invoice added up', () => {
    const lines = parseSalesRows(DESKTOP);
    expect(lines.map((l) => [l.type, l.num, l.item, l.qty, l.date, l.customer])).toEqual([
      ['Invoice', '121301', 'L24', 6, '2026-12-11', 'La Fe'],
      ['Invoice', '121304', 'L24', 3, '2026-12-11', 'El Bodegón'],
      ['Invoice', '121304', 'Banana', 9, '2026-12-11', 'El Bodegón'],
      ['Credit Memo', '121297', 'Banana', -2, '2026-12-10', 'La Fe'],
    ]);
  });

  it('reads a report with an Item column too', () => {
    const lines = parseSalesRows([
      ['Date', 'Transaction type', 'Num', 'Customer', 'Product/Service', 'Quantity'],
      ['2026-12-11', 'Invoice', '7', 'La Fe', 'Produce:Tomato 5x6', '4'],
    ]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ item: 'Tomato 5x6', qty: 4, num: '7' });
  });

  it('says what is wrong with a file it cannot use', () => {
    expect(() => parseSalesRows([['Name', 'Phone']])).toThrow(SalesFileError);
    expect(() => parseSalesRows([['Type', 'Num', 'Qty']])).toThrow(
      expect.objectContaining({ code: 'noLines' }),
    );
  });
});

describe('numbers and days', () => {
  it('reads QuickBooks numbers and dates', () => {
    expect(parseNumber('1,234.5')).toBe(1234.5);
    expect(parseNumber('(3)')).toBe(-3);
    expect(parseNumber('abc')).toBeNull();
    expect(parseDay('12/1/26')).toBe('2026-12-01');
    expect(parseDay('2026-12-11')).toBe('2026-12-11');
    expect(parseDay('')).toBe('');
  });
});

describe('matchItem', () => {
  const lime = testProduce({
    id: 'lime',
    name: 'Lime',
    unit: '200 ct',
    code: 'L24',
    category: 'fruits',
  });
  const lime150 = testProduce({
    id: 'lime150',
    name: 'Lime',
    unit: '110/150 ct',
    category: 'fruits',
  });
  const banana = testProduce({ id: 'banana', name: 'Banana', unit: '40 lbs', category: 'fruits' });
  const all = [lime, lime150, banana];

  it('uses what was chosen last time, also "not Produce"', () => {
    expect(matchItem('BAN-40', all, new Map([['ban-40', 'banana']]))).toEqual({
      produceId: 'banana',
      skip: false,
      source: 'remembered',
    });
    expect(matchItem('Mayonesa', all, new Map([['mayonesa', null]])).skip).toBe(true);
  });

  it('pairs by code, then by name, and not when two items fit', () => {
    expect(matchItem('L24 (Lime 200ct)', all, new Map()).produceId).toBe('lime');
    expect(matchItem('Banana', all, new Map())).toMatchObject({
      produceId: 'banana',
      source: 'name',
    });
    expect(matchItem('Lime', all, new Map()).produceId).toBeNull();
    expect(matchItem('Lime 110/150 ct', all, new Map()).produceId).toBe('lime150');
    expect(matchItem('Tomato Roma', all, new Map()).source).toBe('none');
  });
});

describe('groupByItem and reportSpan', () => {
  it('groups by item, leaves out lines already applied and nets returns', () => {
    const lines = parseSalesRows(DESKTOP);
    const done = new Set([lineKey('Invoice', '121301', 'L24')]);
    const groups = groupByItem(lines, done);
    expect(groups.map((g) => [g.item, g.qty, g.lines.length, g.done.length])).toEqual([
      ['L24', 3, 1, 1],
      ['Banana', 7, 2, 0],
    ]);
    expect(reportSpan(lines)).toEqual({
      from: '2026-12-10',
      to: '2026-12-11',
      invoices: 3,
      firstNum: '121297',
      lastNum: '121304',
    });
  });
});

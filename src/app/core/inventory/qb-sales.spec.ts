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
  suggestItems,
} from './qb-sales';
import { readRows } from '../clients/quickbooks-import';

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

/** The real report Rafa got from QuickBooks Desktop on 12/12/2026 (CSV, Windows-1252). */
const REAL_REPORT = [
  ',"Type","Date","Num","Memo","Name","Qty","Sales Price","Amount","Balance"',
  '"Other Charges",,,,,,,,,""',
  '"BRC. (BROCCOLI CROWN.)",,,,,,,,,""',
  ',"Invoice","12/12/2026","121313","BROCCOLI CROWN.","BEST PRODUCE CORP.",4,22.00,88.00,88.00',
  '"Total BRC. (BROCCOLI CROWN.)",,,,,,4,,88.00,88.00',
  '"CS (CELERY SLEEVE)",,,,,,,,,""',
  ',"Invoice","12/12/2026","121315","CELERY SLEEVE","NATIONAL PRODUCE",3,33.00,99.00,99.00',
  '"Total CS (CELERY SLEEVE)",,,,,,3,,99.00,99.00',
  '"GRO (GREEN ONION)",,,,,,,,,""',
  ',"Invoice","12/12/2026","121314","GREEN ONION","LUIS FIVE STAR",40,23.00,920.00,920.00',
  '"Total GRO (GREEN ONION)",,,,,,40,,920.00,920.00',
  '"LRH (LETTUCE ROMAINE HEART)",,,,,,,,,""',
  ',"Invoice","12/12/2026","121314","LETTUCE ROMAINE HEART","LUIS FIVE STAR",29,26.00,754.00,754.00',
  '"Total LRH (LETTUCE ROMAINE HEART)",,,,,,29,,754.00,754.00',
  '"MAL (MALANGA)",,,,,,,,,""',
  ',"Invoice","12/12/2026","121315","MALANGA ISLEÑA","NATIONAL PRODUCE",10,20.50,205.00,205.00',
  '"Total MAL (MALANGA)",,,,,,10,,205.00,205.00',
  '"Total Other Charges",,,,,,86,,2066.00,2066.00',
  '"TOTAL",,,,,,86,,2066.00,2066.00',
].join('\r\n');

/** Windows-1252 bytes of a text that only has Latin-1 letters. */
function cp1252(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from([...text].map((c) => c.charCodeAt(0)));
}

describe('the real QuickBooks Desktop report', () => {
  const produce = [
    testProduce({ id: 'broccoli', name: 'Broccoli Crown', unit: '', category: 'vegetables' }),
    testProduce({ id: 'broccoli14', name: 'Broccoli Regular', unit: '14 ct' }),
    testProduce({ id: 'celery', name: 'Celery', unit: '', category: 'vegetables' }),
    testProduce({ id: 'onion', name: 'Green Onion', unit: '', category: 'vegetables' }),
    testProduce({ id: 'romaine', name: 'Lettuce Romaine', unit: '', category: 'greens' }),
    testProduce({ id: 'hearts', name: 'Romaine Hearts', unit: '12x3', category: 'greens' }),
    testProduce({ id: 'malanga', name: 'Malanga', unit: '', category: 'roots' }),
  ];

  async function lines() {
    const file = new File([cp1252(REAL_REPORT)], 'report-sales1212.csv', { type: 'text/csv' });
    return parseSalesRows(await readRows(file));
  }

  it('reads each item heading "CODE (NAME)" and leaves out "Other Charges" and the totals', async () => {
    const read = await lines();
    expect(read.map((l) => [l.item, l.num, l.qty, l.date])).toEqual([
      ['BRC. (BROCCOLI CROWN.)', '121313', 4, '2026-12-12'],
      ['CS (CELERY SLEEVE)', '121315', 3, '2026-12-12'],
      ['GRO (GREEN ONION)', '121314', 40, '2026-12-12'],
      ['LRH (LETTUCE ROMAINE HEART)', '121314', 29, '2026-12-12'],
      ['MAL (MALANGA)', '121315', 10, '2026-12-12'],
    ]);
    expect(read[1].customer).toBe('NATIONAL PRODUCE');
  });

  it('pairs by the code (with or without its period) and by the name in brackets', async () => {
    const read = await lines();
    const coded = produce.map((p) =>
      p.id === 'celery' ? { ...p, code: 'CS' } : p.id === 'broccoli' ? { ...p, code: 'BRC' } : p,
    );
    const match = (item: string, list = produce) => matchItem(item, list, new Map());
    expect(match(read[0].item, coded)).toMatchObject({ produceId: 'broccoli', source: 'code' });
    expect(match(read[1].item, coded)).toMatchObject({ produceId: 'celery', source: 'code' });
    expect(match(read[0].item)).toMatchObject({ produceId: 'broccoli', source: 'name' });
    expect(match(read[2].item).produceId).toBe('onion');
    expect(match(read[4].item).produceId).toBe('malanga');
    // Not sure: left to choose, with the closest items first.
    expect(match(read[1].item).source).toBe('none');
    expect(match(read[3].item).source).toBe('none');
    expect(suggestItems(read[1].item, produce)[0].id).toBe('celery');
    expect(suggestItems(read[3].item, produce).map((p) => p.id)).toEqual(
      expect.arrayContaining(['hearts', 'romaine']),
    );
    expect(suggestItems('NZK-17 (MAYONESA)', produce)).toEqual([]);
  });
});

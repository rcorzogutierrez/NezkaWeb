import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REPORTS, buildReport, isoDate, lineKey, rowsOf, tidy } from './parse.mjs';

const [fruits, vegetables] = REPORTS;

const row = (date, extra) => ({
  report_date: date,
  commodity: 'BANANAS',
  package: '40 lb cartons',
  origin: 'COSTA RICA',
  variety: 'Green',
  item_size: '',
  low_price: '16.00',
  high_price: '19.00',
  ...extra,
});

test('dates and text', () => {
  assert.equal(isoDate('12/6/2026'), '2026-12-06');
  assert.equal(isoDate('2026-12-16T00:00:00'), '2026-12-16');
  assert.equal(isoDate('ayer'), null);
  assert.equal(tidy('COSTA RICA'), 'Costa Rica');
  assert.equal(tidy('TOMATOES, CHERRY'), 'Tomatoes, Cherry');
  assert.equal(tidy('Bi-color'), 'Bi-color');
});

test('finds the rows wherever they are nested', () => {
  const body = [{ reportSection: 'Report Details', results: [row('12/16/2026')] }];
  assert.equal(rowsOf(body).length, 1);
  assert.equal(rowsOf({ results: [row('12/16/2026'), row('12/15/2026')] }).length, 2);
});

test('one line per commodity, package, origin, variety and size, aligned with the dates', () => {
  const doc = buildReport(fruits, [
    row('12/15/2026', { low_price: 15, high_price: 18 }),
    row('12/16/2026'),
    row('12/16/2026', { variety: 'Yellow', low_price: '18', high_price: '20' }),
  ]);
  assert.deepEqual(doc.dates, ['2026-12-15', '2026-12-16']);
  assert.equal(doc.reportDate, '2026-12-16');
  assert.equal(doc.lines.length, 2);
  const green = doc.lines.find((l) => l.variety === 'Green');
  assert.deepEqual(green.lo, [15, 16]);
  assert.deepEqual(green.hi, [18, 19]);
  assert.equal(green.commodity, 'Bananas');
  assert.equal(green.origin, 'Costa Rica');
  assert.equal(green.group, 'fruits');
  assert.equal(
    green.key,
    lineKey('fruits', ['Bananas', '40 lb cartons', 'Costa Rica', 'Green', '']),
  );
  const yellow = doc.lines.find((l) => l.variety === 'Yellow');
  assert.deepEqual(yellow.lo, [null, 18]);
});

test('same line twice on a day keeps the widest range; mostly prices fill in', () => {
  const doc = buildReport(fruits, [
    row('12/16/2026', { low_price: 17, high_price: 18 }),
    row('12/16/2026', { low_price: 16, high_price: 19 }),
    row('12/16/2026', {
      variety: 'Red',
      low_price: '',
      high_price: '',
      mostly_low_price: 20,
      mostly_high_price: 21,
    }),
    row('12/16/2026', { variety: 'None', low_price: '', high_price: '' }),
  ]);
  assert.deepEqual(doc.lines.find((l) => l.variety === 'Green').lo, [16]);
  assert.deepEqual(doc.lines.find((l) => l.variety === 'Green').hi, [19]);
  assert.deepEqual(doc.lines.find((l) => l.variety === 'Red').hi, [21]);
  assert.equal(doc.lines.length, 2);
});

test('herbs get their own group in the vegetables report', () => {
  const doc = buildReport(vegetables, [
    row('12/16/2026', { commodity: 'BASIL' }),
    row('12/16/2026', { commodity: 'CUCUMBERS' }),
  ]);
  assert.equal(doc.lines.find((l) => l.commodity === 'Basil').group, 'herbs');
  assert.equal(doc.lines.find((l) => l.commodity === 'Cucumbers').group, 'vegetables');
});

test('keeps at most the last days', () => {
  const rows = Array.from({ length: 40 }, (_, i) =>
    row(`2026-11-${String((i % 30) + 1).padStart(2, '0')}`),
  );
  rows.push(row('12/01/2026'));
  const doc = buildReport(fruits, rows, 30);
  assert.equal(doc.dates.length, 30);
  assert.equal(doc.dates.at(-1), '2026-12-01');
});

/**
 * Reads the sales report exported from QuickBooks Desktop (Reports > Sales > Sales by Item
 * Detail, then Excel or CSV) and turns it into lines to take out of the inventory.
 *
 * In that report the item is not a column: each item is a heading row (in a column left of
 * "Type", "Inventory:Produce:L24" style paths split over columns), followed by one row per
 * invoice line and a "Total ..." row. Other reports, and QuickBooks Online, do have an Item
 * ("Product/Service") column; both shapes are read. Column names are matched by alias.
 */
import { fold } from '../clients/client';
import { normalizeHeader } from '../clients/quickbooks-import';
import type { Produce } from '../produce/produce';
import { INVENTORY_MAX, roundQty } from './inventory';

type Column = 'type' | 'date' | 'num' | 'name' | 'memo' | 'item' | 'qty';

const ALIASES: Record<Column, readonly string[]> = {
  type: ['type', 'transactiontype', 'txntype', 'tipo'],
  date: ['date', 'transactiondate', 'txndate', 'fecha'],
  num: ['num', 'no', 'number', 'refno', 'invoiceno', 'invoicenumber', 'docnum', 'numero'],
  name: ['name', 'customer', 'customername', 'cliente', 'sourcename'],
  memo: ['memo', 'description', 'memodescription', 'salesdescription', 'descripcion'],
  item: ['item', 'itemname', 'productservice', 'product', 'producto', 'itemfullname'],
  qty: ['qty', 'quantity', 'cantidad', 'cant'],
};

export class SalesFileError extends Error {
  constructor(readonly code: 'noQtyColumn' | 'noLines') {
    super(code);
  }
}

/** One invoice line of the report (lines of the same item in one invoice are added up). */
export interface SalesLine {
  /** "Invoice", "Sales Receipt", "Credit Memo". */
  readonly type: string;
  /** YYYY-MM-DD, or '' when the file has no date. */
  readonly date: string;
  readonly num: string;
  readonly customer: string;
  /** The item as QuickBooks names it, without its parent ("L24", "Lime 200ct"). */
  readonly item: string;
  /** Boxes sold; negative for a credit memo (a return). */
  readonly qty: number;
  /** Same type, number and item: the same line, so it is never taken out twice. */
  readonly key: string;
}

/** "Invoice|121301|l24": the line's identity, stored as a document id (no "/"). */
export function lineKey(type: string, num: string, item: string): string {
  return encodeURIComponent(`${fold(type)}|${fold(num)}|${fold(item)}`).slice(0, 700);
}

/** A remembered pairing: the folded QuickBooks item name, as a document id. */
export function itemKey(item: string): string {
  return encodeURIComponent(fold(item)).slice(0, 700);
}

/** "1,234.5", "(3)", "-3" -> number; null when it is not one. */
export function parseNumber(value: string): number | null {
  let clean = value.trim().replace(/[$\s]/g, '');
  if (!clean) return null;
  let negative = false;
  if (/^\(.*\)$/.test(clean)) {
    negative = true;
    clean = clean.slice(1, -1);
  }
  clean = clean.replace(/,/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(clean)) return null;
  const n = Number(clean);
  return negative ? -n : n;
}

/** "12/11/2026", "2026-12-11", an Excel date as text -> "2026-12-11"; '' when unknown. */
export function parseDay(value: string): string {
  const text = value.trim();
  if (!text) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(text);
  if (m) {
    const year = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return `${year}-${pad(+m[1])}-${pad(+m[2])}`;
  }
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return '';
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`;
}

/** "Inventory:Produce:L24" -> "L24". */
function lastSegment(text: string): string {
  const parts = text.split(':');
  return parts[parts.length - 1].trim();
}

function findHeader(rows: readonly (readonly string[])[]) {
  for (let r = 0; r < Math.min(rows.length, 30); r++) {
    const columns = new Map<Column, number>();
    rows[r].forEach((cell, c) => {
      const h = normalizeHeader(cell);
      for (const [col, aliases] of Object.entries(ALIASES) as [Column, readonly string[]][]) {
        if (!columns.has(col) && aliases.includes(h)) columns.set(col, c);
      }
    });
    if (columns.has('qty') && (columns.has('num') || columns.has('type') || columns.has('item'))) {
      return { row: r, columns };
    }
  }
  return null;
}

/** The lines of the report, with the same item of one invoice added up. */
export function parseSalesRows(rows: readonly (readonly string[])[]): readonly SalesLine[] {
  const header = findHeader(rows);
  if (!header) throw new SalesFileError('noQtyColumn');
  const { columns } = header;
  const at = (row: readonly string[], col: Column) => {
    const i = columns.get(col);
    return i === undefined ? '' : String(row[i] ?? '').trim();
  };
  // Headings of the item sections sit left of the first data column.
  const firstData = Math.min(...[...columns.values()]);
  const lines = new Map<string, { -readonly [K in keyof SalesLine]: SalesLine[K] }>();
  let section = '';
  for (const row of rows.slice(header.row + 1)) {
    const qty = parseNumber(at(row, 'qty'));
    const type = at(row, 'type');
    const num = at(row, 'num');
    const isLine = qty !== null && (type !== '' || num !== '');
    if (!isLine) {
      const heading = row
        .slice(0, Math.max(firstData, 1))
        .map((c) => String(c ?? '').trim())
        .filter(Boolean)
        .at(-1);
      if (heading && !/^total\b/i.test(heading)) section = lastSegment(heading);
      continue;
    }
    const item = lastSegment(at(row, 'item') || section).slice(0, INVENTORY_MAX.item);
    if (!item || qty === 0) continue;
    const key = lineKey(type, num, item);
    const prev = lines.get(key);
    if (prev) {
      prev.qty = roundQty(prev.qty + qty);
    } else {
      lines.set(key, {
        type,
        date: parseDay(at(row, 'date')),
        num,
        customer: at(row, 'name'),
        item,
        qty: roundQty(qty),
        key,
      });
    }
  }
  const out = [...lines.values()].filter((l) => l.qty !== 0);
  if (!out.length) throw new SalesFileError('noLines');
  return out;
}

// Pairing with the app's items ------------------------------------------------------------------

/** How a QuickBooks item was paired with an item of the app. */
export type MatchSource = 'remembered' | 'code' | 'name' | 'none';

export interface ItemMatch {
  /** The item in the app; null: not paired. */
  readonly produceId: string | null;
  /** True when it was marked "not Produce" (a Nezka product, a service...). */
  readonly skip: boolean;
  readonly source: MatchSource;
}

/** Remembered pairings: folded QuickBooks item -> item id, or null for "not Produce". */
export type ItemMap = ReadonlyMap<string, string | null>;

/** Letters and digits only: "BRC." and "brc" are the same code. */
function bareCode(text: string): string {
  return fold(text).replace(/[^a-z0-9#]+/g, '');
}

/** "L24 (Lime 200ct)", "BRC. (BROCCOLI CROWN.)" -> "l24", "brc"; QuickBooks codes are one word. */
function firstWord(text: string): string {
  return bareCode(fold(text).split(/[\s(]+/)[0] ?? '');
}

/** "BRC. (BROCCOLI CROWN.)" -> "broccoli crown": lower case, only letters, digits and spaces. */
function plain(text: string): string {
  return fold(text)
    .replace(/[^a-z0-9#]+/g, ' ')
    .trim();
}

/** The words of a name, without a plural "s" ("hearts" and "heart" are the same word). */
function words(text: string): ReadonlySet<string> {
  return new Set(
    plain(text)
      .split(' ')
      .filter(Boolean)
      .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)),
  );
}

/** The names QuickBooks may give an item: all of it, without its code, and what is in (). */
function namesOf(item: string): readonly string[] {
  const names = [plain(item), plain(item.replace(/^\S+\s+/, ''))];
  const inside = /\(([^)]+)\)/.exec(item)?.[1];
  if (inside) names.push(plain(inside));
  return [...new Set(names.filter(Boolean))];
}

/**
 * Pairs a QuickBooks item with one of the app: what was chosen last time, else the same code,
 * else the same name (with or without its unit). Nothing when two items fit.
 */
export function matchItem(item: string, produce: readonly Produce[], map: ItemMap): ItemMatch {
  const key = fold(item);
  if (map.has(key)) {
    const id = map.get(key) ?? null;
    if (id === null) return { produceId: null, skip: true, source: 'remembered' };
    if (produce.some((p) => p.id === id)) {
      return { produceId: id, skip: false, source: 'remembered' };
    }
  }
  const code = firstWord(item);
  const byCode = code ? produce.filter((p) => p.code && bareCode(p.code) === code) : [];
  if (byCode.length === 1) return { produceId: byCode[0].id, skip: false, source: 'code' };

  const wanted = namesOf(item);
  const byName = produce.filter((p) => {
    const names = [plain(p.name), plain(`${p.name} ${p.unit}`)];
    return wanted.some((w) => names.includes(w));
  });
  // The name alone can fit several packs ("Lime" 200 ct and 110/150 ct): then it is not sure.
  const exact = byName.filter((p) => wanted.includes(plain(`${p.name} ${p.unit}`)));
  const pick = exact.length === 1 ? exact : byName;
  if (pick.length === 1) return { produceId: pick[0].id, skip: false, source: 'name' };
  return { produceId: null, skip: false, source: 'none' };
}

/**
 * Items of the app whose name shares words with the QuickBooks item, best first ("LRH (LETTUCE
 * ROMAINE HEART)" -> Romaine Hearts, Lettuce Romaine). Only shown first in the list to choose
 * from: a guess is never applied by itself.
 */
export function suggestItems(
  item: string,
  produce: readonly Produce[],
  max = 3,
): readonly Produce[] {
  const sold = new Set(namesOf(item).flatMap((n) => [...words(n)]));
  if (!sold.size) return [];
  return produce
    .map((p) => {
      const own = words(p.name);
      const shared = [...own].filter((w) => sold.has(w)).length;
      // Share of the app's name found in QuickBooks', then of QuickBooks' name found in the app's.
      return { p, score: shared ? shared / own.size + shared / sold.size / 10 : 0 };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || Number(b.p.active) - Number(a.p.active))
    .slice(0, max)
    .map((s) => s.p);
}

/** Every line of one QuickBooks item, shown as one row to pair. */
export interface ItemGroup {
  readonly item: string;
  readonly key: string;
  readonly lines: readonly SalesLine[];
  /** Lines already taken out in an earlier import. */
  readonly done: readonly SalesLine[];
  /** Boxes still to take out (returns netted). */
  readonly qty: number;
}

/** The report's lines grouped by item, in the order they appear. */
export function groupByItem(
  lines: readonly SalesLine[],
  imported: ReadonlySet<string>,
): readonly ItemGroup[] {
  const groups = new Map<string, { item: string; lines: SalesLine[]; done: SalesLine[] }>();
  for (const line of lines) {
    const key = fold(line.item);
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { item: line.item, lines: [], done: [] }));
    (imported.has(line.key) ? g.done : g.lines).push(line);
  }
  return [...groups].map(([key, g]) => ({
    item: g.item,
    key,
    lines: g.lines,
    done: g.done,
    qty: roundQty(g.lines.reduce((sum, l) => sum + l.qty, 0)),
  }));
}

/** First and last date and invoice number of some lines. */
export function reportSpan(lines: readonly SalesLine[]) {
  const days = lines
    .map((l) => l.date)
    .filter(Boolean)
    .sort();
  const nums = [...new Set(lines.map((l) => l.num).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'en', { numeric: true }),
  );
  return {
    from: days[0] ?? '',
    to: days.at(-1) ?? '',
    invoices: nums.length,
    firstNum: nums[0] ?? '',
    lastNum: nums.at(-1) ?? '',
  };
}

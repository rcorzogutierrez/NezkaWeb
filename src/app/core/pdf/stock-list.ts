import type { jsPDF } from 'jspdf';
import { longDate } from '../estimates/estimate';
import { type StockCheck, type StockLevel, type StockRow, qtyText } from '../inventory/inventory';
import { PRODUCE_CATEGORIES, PRODUCE_CATEGORY_PDF, type ProduceCategory } from '../produce/produce';
import {
  BLUE,
  type BrandImages,
  CONTENT_BOTTOM,
  CONTENT_W,
  GREEN,
  MARGIN,
  MUTED,
  Painter,
  RED,
  ROW_ALT,
  WHITE,
  companyHeading,
  pageFrame,
} from './pdf-kit';

export const STOCK_LIST_TITLE = 'Stock on Hand';

export interface StockListInput {
  /** The rows as the screen shows them; the PDF groups them by kind of produce. */
  readonly rows: readonly StockRow[];
  /** ISO date printed on the list. */
  readonly date: string;
  /** Time of day printed next to the date, such as "11:54 AM". */
  readonly time: string;
  /** What the list was narrowed to, such as "Fruits · Low stock"; empty for everything. */
  readonly scope: string;
}

const GROUP_H = 18;
const ROW_H = 18;
const TEXT = 8.5;
const AMBER = '#8a5a00';

// Columns: item, pack, cases (right aligned), status.
const PACK_X = MARGIN + 270;
const CASES_RIGHT = MARGIN + 430;
const STATUS_X = MARGIN + 448;

const STATUS: Record<StockLevel, { readonly text: string; readonly color?: string }> = {
  out: { text: 'Out of stock', color: RED },
  low: { text: 'Low', color: AMBER },
  ok: { text: 'OK', color: GREEN },
  none: { text: 'Not counted', color: MUTED },
};

/** The rows grouped by kind of produce, keeping the screen's order inside each group. */
export function stockListGroups(
  rows: readonly StockRow[],
): readonly { readonly category: ProduceCategory; readonly rows: readonly StockRow[] }[] {
  return PRODUCE_CATEGORIES.map((category) => ({
    category,
    rows: rows.filter((r) => r.item.category === category),
  })).filter((g) => g.rows.length > 0);
}

/** One column: item, pack, cases and status, grouped by kind of produce. Returns the page count. */
export function drawStockList(doc: jsPDF, input: StockListInput, brand: BrandImages): number {
  const p = new Painter(doc);
  let page = 1;
  pageFrame(p, page, STOCK_LIST_TITLE);
  companyHeading(p, brand);
  let y = titleBlock(p, input) + 14;

  for (const group of stockListGroups(input.rows)) {
    let rowIndex = 0;
    let first = true;
    for (const row of group.rows) {
      // A group title never stays alone at the bottom of a page.
      const need = (first ? GROUP_H + 4 : 0) + ROW_H;
      if (y + need > CONTENT_BOTTOM) {
        doc.addPage();
        pageFrame(p, ++page, STOCK_LIST_TITLE);
        y = 36;
        groupBar(p, group.category, !first, y);
        y += GROUP_H;
        rowIndex = 0;
      } else if (first) {
        if (y > 36) y += 4;
        groupBar(p, group.category, false, y);
        y += GROUP_H;
      }
      first = false;
      if (rowIndex % 2 === 1) p.fill(MARGIN, y, CONTENT_W, ROW_H, ROW_ALT);
      drawRow(p, row, y);
      y += ROW_H;
      rowIndex++;
    }
  }
  return page;
}

function groupBar(p: Painter, category: ProduceCategory, more: boolean, y: number): void {
  p.fill(MARGIN, y, CONTENT_W, GROUP_H, BLUE);
  const title = PRODUCE_CATEGORY_PDF[category] + (more ? ' (CONT.)' : '');
  const head = { bold: true, color: WHITE };
  p.text(title, MARGIN + 8, y, PACK_X - MARGIN - 16, GROUP_H, 7.5, head);
  p.text('PACK', PACK_X, y, 80, GROUP_H, 7, head);
  p.text('CASES', CASES_RIGHT - 60, y, 60, GROUP_H, 7, { ...head, align: 'right' });
  p.text('STATUS', STATUS_X, y, 80, GROUP_H, 7, head);
}

function drawRow(p: Painter, row: StockRow, y: number): void {
  const { item, stock, level } = row;
  p.hline(MARGIN, MARGIN + CONTENT_W, y + ROW_H);
  p.text(item.name, MARGIN + 8, y, PACK_X - MARGIN - 16, ROW_H, TEXT, { bold: true });
  p.text(item.unit || '—', PACK_X, y, CASES_RIGHT - PACK_X - 70, ROW_H, TEXT, { color: MUTED });
  p.text(stock ? qtyText(stock.qty) : '—', CASES_RIGHT - 60, y, 60, ROW_H, 9.5, {
    bold: true,
    color: level === 'out' ? RED : level === 'none' ? MUTED : undefined,
    align: 'right',
  });
  const status = STATUS[level];
  p.text(status.text, STATUS_X, y, MARGIN + CONTENT_W - STATUS_X - 8, ROW_H, TEXT, {
    bold: level === 'out' || level === 'low',
    color: status.color,
  });
}

function titleBlock(p: Painter, input: StockListInput): number {
  const top = 117;
  const height = 46;
  p.fill(MARGIN, top, CONTENT_W, height, ROW_ALT);
  p.fill(MARGIN, top, 4, height, BLUE);
  const left = MARGIN + 16;
  p.text('STOCK ON HAND', left, top + 8, CONTENT_W / 2, 18, 13, { bold: true, color: BLUE });
  const count = input.rows.length;
  const items = `${count} item${count === 1 ? '' : 's'} · Quantities in cases`;
  const detail = input.scope ? `${input.scope} · ${items}` : `All fresh produce · ${items}`;
  p.text(detail, left, top + 26, CONTENT_W - 170, 18, 7.2, { color: MUTED });
  const right = MARGIN + CONTENT_W / 2;
  const w = CONTENT_W / 2 - 14;
  p.text('AS OF', right, top + 8, w, 12, 6.3, { bold: true, color: BLUE, align: 'right' });
  const when = `${longDate(input.date)} · ${input.time}`;
  p.text(when, right, top + 22, w, 12, 8, { bold: true, align: 'right' });
  return top + height;
}

const CHECK_PDF: Record<StockCheck, string> = {
  low: 'Low stock',
  out: 'Out of stock',
  noMin: 'No minimum',
};

/** What the screen was narrowed to, in English for the PDF: "Fruits · Low stock · Search: man". */
export function stockListScope(
  category: ProduceCategory | 'all',
  check: StockCheck | null,
  search: string,
): string {
  const parts: string[] = [];
  if (category !== 'all') {
    const name = PRODUCE_CATEGORY_PDF[category].toLowerCase();
    parts.push(name.charAt(0).toUpperCase() + name.slice(1));
  }
  if (check) parts.push(CHECK_PDF[check]);
  if (search.trim()) parts.push(`Search: ${search.trim()}`);
  return parts.join(' · ');
}

/** `Inventory_Elpidio_Jr_2026-12-14.pdf`. */
export function stockListFileName(date: string): string {
  return `Inventory_Elpidio_Jr_${date}.pdf`;
}

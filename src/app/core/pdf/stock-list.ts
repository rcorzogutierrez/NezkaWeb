import type { jsPDF } from 'jspdf';
import { longDate } from '../estimates/estimate';
import { type StockCheck, type StockLevel, type StockRow, qtyText } from '../inventory/inventory';
import {
  PRODUCE_CATEGORIES,
  PRODUCE_CATEGORY_PDF,
  type ProduceCategory,
  produceName,
} from '../produce/produce';
import { type BrandImages, COMPANY_NAME, CONTENT_W, MARGIN, Painter } from './pdf-kit';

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

// Black and white, thin lines only, two columns: it prints with little ink and fits about
// a hundred items on a page.
const BLACK_INK = '#000000';
const GREY = '#555555';
const RULE = '#c8c8c8';
const GAP = 20;
const COL_W = (CONTENT_W - GAP) / 2;
const HEAD_H = 12;
const GROUP_H = 16;
const ROW_H = 13;
const FOOT_Y = 760;
const BOTTOM = FOOT_Y - 8;

// Column offsets inside each half: item, pack, cases (right aligned), status.
const PACK_DX = 118;
const CASES_DX = 196;
const STATUS_DX = 204;

const STATUS: Record<StockLevel, { readonly text: string; readonly strong: boolean }> = {
  out: { text: 'OUT', strong: true },
  low: { text: 'Low', strong: true },
  ok: { text: 'OK', strong: false },
  none: { text: 'Not counted', strong: false },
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

/**
 * Two columns of item, pack, cases and status, grouped by kind of produce, in black and white.
 * Returns the page count.
 */
export function drawStockList(doc: jsPDF, input: StockListInput, brand: BrandImages): number {
  const p = new Painter(doc);
  const when = `${longDate(input.date)} · ${input.time}`;
  let page = 1;
  let headTop = heading(p, input, brand, when);
  columnHeads(p, colX(0), headTop);
  let pageTop = headTop + HEAD_H + 2;
  let col = 0;
  let y = pageTop;

  const nextColumn = () => {
    if (col === 0) {
      col = 1;
    } else {
      footer(p, page, when);
      doc.addPage();
      page++;
      col = 0;
      headTop = 30;
      pageTop = headTop + HEAD_H + 2;
    }
    columnHeads(p, colX(col), headTop);
    y = pageTop;
  };

  for (const group of stockListGroups(input.rows)) {
    let first = true;
    for (const row of group.rows) {
      // A group title never stays alone at the bottom of a column.
      const need = (first ? GROUP_H + 6 : 0) + ROW_H;
      if (y + need > BOTTOM) {
        nextColumn();
        groupTitle(p, group.category, !first, colX(col), y);
        y += GROUP_H;
      } else if (first) {
        if (y > pageTop) y += 6;
        groupTitle(p, group.category, false, colX(col), y);
        y += GROUP_H;
      }
      first = false;
      drawRow(p, row, colX(col), y);
      y += ROW_H;
    }
  }
  footer(p, page, when);
  return page;
}

function colX(col: number): number {
  return MARGIN + col * (COL_W + GAP);
}

/** Grey logo on the left; title, date and time, and what was printed on the right. */
function heading(p: Painter, input: StockListInput, brand: BrandImages, when: string): number {
  p.image(brand.logoGray ?? null, MARGIN, 28, 96, 40.5);
  const right = { align: 'right' as const };
  p.text(STOCK_LIST_TITLE, MARGIN, 30, CONTENT_W, 18, 15, { ...right, bold: true });
  p.text(when, MARGIN, 49, CONTENT_W, 12, 9, right);
  const count = input.rows.length;
  const items = `${count} item${count === 1 ? '' : 's'} · Quantities in cases`;
  const detail = input.scope ? `${input.scope} · ${items}` : `All fresh produce · ${items}`;
  p.text(detail, MARGIN, 61, CONTENT_W, 12, 7.5, { ...right, color: GREY });
  p.hline(MARGIN, MARGIN + CONTENT_W, 80, BLACK_INK, 0.8);
  return 90;
}

/** The column titles over one column, drawn only once that column is used. */
function columnHeads(p: Painter, x: number, y: number): void {
  const head = { color: GREY };
  p.text('Item', x + 2, y, PACK_DX - 8, HEAD_H, 6.5, head);
  p.text('Pack', x + PACK_DX, y, 60, HEAD_H, 6.5, head);
  p.text('Cases', x + CASES_DX - 40, y, 40, HEAD_H, 6.5, { ...head, align: 'right' });
  p.text('Status', x + STATUS_DX, y, COL_W - STATUS_DX, HEAD_H, 6.5, head);
}

function groupTitle(
  p: Painter,
  category: ProduceCategory,
  more: boolean,
  x: number,
  y: number,
): void {
  const title = PRODUCE_CATEGORY_PDF[category] + (more ? ' (cont.)' : '');
  p.text(title, x + 2, y, COL_W - 4, GROUP_H, 7.5, { bold: true, color: BLACK_INK });
  p.hline(x, x + COL_W, y + GROUP_H, BLACK_INK, 0.8);
}

function drawRow(p: Painter, row: StockRow, x: number, y: number): void {
  const { item, stock, level } = row;
  p.text(produceName(item), x + 2, y, PACK_DX - 8, ROW_H, 8, { color: BLACK_INK });
  p.text(item.unit || '—', x + PACK_DX, y, CASES_DX - PACK_DX - 44, ROW_H, 7.5, { color: GREY });
  p.text(stock ? qtyText(stock.qty) : '—', x + CASES_DX - 40, y, 40, ROW_H, 8.5, {
    bold: true,
    color: BLACK_INK,
    align: 'right',
  });
  const status = STATUS[level];
  p.text(status.text, x + STATUS_DX, y, COL_W - STATUS_DX, ROW_H, 7.5, {
    bold: status.strong,
    color: status.strong ? BLACK_INK : GREY,
  });
  p.hline(x, x + COL_W, y + ROW_H, RULE, 0.4);
}

/** Company, title, date and page number in small grey type. */
function footer(p: Painter, page: number, when: string): void {
  p.hline(MARGIN, MARGIN + CONTENT_W, FOOT_Y, RULE, 0.5);
  const label = `${COMPANY_NAME} · ${STOCK_LIST_TITLE} · ${when}`;
  p.text(label, MARGIN, FOOT_Y + 3, CONTENT_W - 60, 12, 7, { color: GREY });
  p.text(`Page ${page}`, MARGIN, FOOT_Y + 3, CONTENT_W, 12, 7, { color: GREY, align: 'right' });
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

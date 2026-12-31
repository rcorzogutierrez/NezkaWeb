import type { jsPDF } from 'jspdf';
import { longDate } from '../estimates/estimate';
import {
  PRODUCE_CATEGORY_PDF,
  type Produce,
  type ProduceCategory,
  listNote,
} from '../produce/produce';
import {
  BLUE,
  type BrandImages,
  CONTENT_W,
  FOOTER_Y,
  MARGIN,
  MUTED,
  Painter,
  ROW_ALT,
  WHITE,
  companyHeading,
  money,
  pageFrame,
} from './pdf-kit';

export const PRICE_LIST_TITLE = 'Price List';

export interface PriceListInput {
  /** Items in print order (by group, then name). */
  readonly items: readonly Produce[];
  /** ISO date printed on the list. */
  readonly date: string;
  /** Print the brands after the pack (off unless the person turns it on). */
  readonly brands?: boolean;
}

const GAP = 24;
const COL_W = (CONTENT_W - GAP) / 2;
const GROUP_H = 18;
const ROW_H = 17;
const PRICE_W = 54;
const TEXT = 8;
const UNIT = 7;
/** The notice above the footer, on every page. */
const NOTICE_Y = FOOTER_Y - 16;
const BOTTOM = NOTICE_Y - 6;
const NOTICE = 'PRICE AND AVAILABILITY SUBJECT TO CHANGE WITHOUT NOTICE';

type Entry =
  | { readonly kind: 'group'; readonly category: ProduceCategory; readonly more: boolean }
  | { readonly kind: 'item'; readonly item: Produce };

/** Two columns grouped by kind of produce: fruits, vegetables… An item without price says "Call". */
export function drawPriceList(doc: jsPDF, input: PriceListInput, brand: BrandImages): number {
  const p = new Painter(doc);
  let page = 1;
  frame(p, page);
  companyHeading(p, brand);
  const top = titleBlock(p, input) + 14;

  // A list that fits on the first page is split in two even columns instead of filling the
  // left one first.
  const groups = new Set(input.items.map((i) => i.category)).size;
  const total = input.items.length * ROW_H + groups * (GROUP_H + 4);
  const firstLimit =
    total <= 2 * (BOTTOM - top) ? Math.min(BOTTOM, top + total / 2 + ROW_H) : BOTTOM;

  let col = 0;
  let y = top;
  let pageTop = top;
  let rowIndex = 0;
  const nextColumn = () => {
    if (col === 0) {
      col = 1;
    } else {
      doc.addPage();
      frame(p, ++page);
      col = 0;
      pageTop = 36;
    }
    y = pageTop;
  };

  let current: ProduceCategory | null = null;
  for (const item of input.items) {
    const newGroup = item.category !== current;
    // A group title never stays alone at the bottom of a column.
    const need = (newGroup ? GROUP_H + 4 : 0) + ROW_H;
    const limit = page === 1 && col === 0 ? firstLimit : BOTTOM;
    if (y + need > limit) {
      nextColumn();
      drawEntry(p, { kind: 'group', category: item.category, more: !newGroup }, col, y);
      y += GROUP_H;
      rowIndex = 0;
    } else if (newGroup) {
      if (y > pageTop) y += 4;
      drawEntry(p, { kind: 'group', category: item.category, more: false }, col, y);
      y += GROUP_H;
      rowIndex = 0;
    }
    current = item.category;
    if (rowIndex % 2 === 1) p.fill(colX(col), y, COL_W, ROW_H, ROW_ALT);
    drawEntry(p, { kind: 'item', item }, col, y, !!input.brands);
    y += ROW_H;
    rowIndex++;
  }
  return page;
}

function colX(col: number): number {
  return MARGIN + col * (COL_W + GAP);
}

function drawEntry(p: Painter, entry: Entry, col: number, y: number, brands = false): void {
  const x = colX(col);
  if (entry.kind === 'group') {
    p.fill(x, y, COL_W, GROUP_H, BLUE);
    const title = PRODUCE_CATEGORY_PDF[entry.category] + (entry.more ? ' (CONT.)' : '');
    p.text(title, x + 8, y, COL_W - PRICE_W - 16, GROUP_H, 7, { bold: true, color: WHITE });
    p.text('PRICE', x, y, COL_W - 8, GROUP_H, 7, { bold: true, color: WHITE, align: 'right' });
    return;
  }
  const { item } = entry;
  p.hline(x, x + COL_W, y + ROW_H);
  const textW = COL_W - PRICE_W - 16;
  p.font(TEXT, true);
  const name = p.fit(item.name, textW);
  p.text(name, x + 8, y, textW, ROW_H, TEXT, { bold: true });
  let used = p.doc.getTextWidth(name);
  // The note tells apart items with the same name, always in brackets: "(California)".
  const listed = listNote(item);
  if (listed && used + 20 < textW) {
    p.font(TEXT, false);
    const note = p.fit(`(${listed})`, textW - used - 5);
    p.text(note, x + 8 + used + 5, y, textW - used - 5, ROW_H, TEXT);
    used += 5 + p.doc.getTextWidth(note);
  }
  const extra = [item.unit, brands ? item.brands.join(', ') : ''].filter(Boolean).join(' · ');
  if (extra && used + 20 < textW) {
    p.text(extra, x + 8 + used + 5, y, textW - used - 5, ROW_H, UNIT, { color: MUTED });
  }
  const price = item.price === null ? 'Call' : money(item.price);
  p.text(price, x, y, COL_W - 8, ROW_H, TEXT, {
    bold: item.price !== null,
    color: item.price === null ? MUTED : undefined,
    align: 'right',
  });
}

function frame(p: Painter, page: number): void {
  pageFrame(p, page, PRICE_LIST_TITLE);
  p.text(NOTICE, MARGIN, NOTICE_Y, CONTENT_W, 12, 6.5, {
    bold: true,
    color: MUTED,
    align: 'center',
  });
}

function titleBlock(p: Painter, input: PriceListInput): number {
  const top = 117;
  const height = 46;
  p.fill(MARGIN, top, CONTENT_W, height, ROW_ALT);
  p.fill(MARGIN, top, 4, height, BLUE);
  const left = MARGIN + 16;
  p.text('OFFICIAL PRICE LIST', left, top + 8, CONTENT_W / 2, 18, 13, { bold: true, color: BLUE });
  const count = input.items.length;
  const detail = `Fresh fruits & vegetables · ${count} item${count === 1 ? '' : 's'} · Prices in USD`;
  p.text(detail, left, top + 26, CONTENT_W - 140, 18, 7.2, { color: MUTED });
  const right = MARGIN + CONTENT_W / 2;
  const w = CONTENT_W / 2 - 14;
  p.text('DATE', right, top + 8, w, 12, 6.3, { bold: true, color: BLUE, align: 'right' });
  p.text(longDate(input.date), right, top + 22, w, 12, 7.5, { bold: true, align: 'right' });
  return top + height;
}

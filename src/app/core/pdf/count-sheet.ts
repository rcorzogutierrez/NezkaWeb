import type { jsPDF } from 'jspdf';
import { longDate } from '../estimates/estimate';
import { type CountReason, qtyText, roundQty } from '../inventory/inventory';
import type { CountStatus } from '../inventory/physical-count';
import {
  PRODUCE_CATEGORIES,
  PRODUCE_CATEGORY_PDF,
  type ProduceCategory,
  palletBaseOf,
  produceName,
} from '../produce/produce';
import { type BrandImages, COMPANY_NAME, CONTENT_W, MARGIN, Painter } from './pdf-kit';

// The physical count on paper, in the black-and-white, two-column look of the stock list: a blank
// sheet to count by hand, and the result of a count. In English, like the stock list.

export const COUNT_SHEET_TITLE = 'Count Sheet';
export const COUNT_RESULT_TITLE = 'Physical Count';

/** One item of the blank sheet. */
export interface SheetItem {
  readonly name: string;
  /** Shown after the name, as on the price list ("California"). */
  readonly note?: string;
  readonly unit: string;
  readonly category: ProduceCategory;
  /** Brands it comes in: the sheet gives each one its own box. */
  readonly brands?: readonly string[];
  /** Cases per layer of a pallet, printed as a reference to count by layers. */
  readonly palletBase?: number | null;
  /** The same, per brand. */
  readonly brandBases?: Readonly<Record<string, number>>;
}

/** The base printed on a line: the brand's, or the item's. */
function sheetBase(item: SheetItem, brand: string | null): number | null {
  return palletBaseOf(
    { palletBase: item.palletBase ?? null, brandBases: item.brandBases ?? {} },
    brand,
  );
}

/** One counted item of the result. */
export interface ResultLine extends Omit<SheetItem, 'brands'> {
  readonly counted: number | null;
  readonly app: number;
  readonly initial: boolean;
  readonly reason: CountReason;
  /** Cases of each brand, when it was counted by brand. */
  readonly brands?: readonly { readonly brand: string; readonly counted: number }[];
  /**
   * The product's plain name ("Lettuce Iceberg"): items next to each other with the same one
   * are the same product in two items, and get a total line under them.
   */
  readonly group?: string;
}

/** The total of the items of one product, printed under them. */
interface Subtotal {
  readonly name: string;
  readonly counted: number;
  readonly app: number;
}

/** A line of the result: an item, one of its brands, or the total of a product. */
type ResultRow = Row<ResultLine> | (Row<null> & { readonly total: Subtotal });

function sameGroup(a: ResultLine, b: ResultLine): boolean {
  const key = (l: ResultLine) => (l.group ?? '').trim().toLocaleLowerCase('en');
  return a.category === b.category && !!key(a) && key(a) === key(b);
}

/** Every item with its brands, and a total under the items that are the same product. */
function resultRows(lines: readonly ResultLine[]): ResultRow[] {
  const rows: ResultRow[] = [];
  for (let i = 0; i < lines.length;) {
    let j = i + 1;
    while (j < lines.length && sameGroup(lines[i], lines[j])) j++;
    const run = lines.slice(i, j);
    rows.push(...withBrands(run, (l) => (l.brands ?? []).map((b) => b.brand)));
    if (run.length > 1) {
      rows.push({
        item: null,
        brand: null,
        category: run[0].category,
        total: {
          name: run[0].group!.trim(),
          counted: roundQty(run.reduce((n, l) => n + (l.counted ?? 0), 0)),
          app: roundQty(run.reduce((n, l) => n + l.app, 0)),
        },
      });
    }
    i = j;
  }
  return rows;
}

/** A line of a page: the item itself, or one of its brands just under it. */
interface Row<T> {
  readonly item: T;
  readonly brand: string | null;
  readonly category: ProduceCategory;
}

/** The item, then one line per brand (indented), so a brand never strays from its item. */
function withBrands<T extends { category: ProduceCategory }>(
  items: readonly T[],
  brandsOf: (item: T) => readonly string[],
): Row<T>[] {
  return items.flatMap((item) => [
    { item, brand: null, category: item.category },
    ...brandsOf(item).map((brand) => ({ item, brand, category: item.category })),
  ]);
}

export interface CountResultInput {
  readonly day: string;
  readonly countedBy: string;
  readonly status: CountStatus;
  readonly closedByName: string;
  readonly closedAt: Date | null;
  /** Last day of QuickBooks sales imported, or empty. */
  readonly salesThrough: string;
  readonly lines: readonly ResultLine[];
  /** Items on the count, counted or not. */
  readonly total: number;
}

const BLACK_INK = '#000000';
const GREY = '#555555';
const RULE = '#c8c8c8';
const GAP = 20;
const COL_W = (CONTENT_W - GAP) / 2;
const HEAD_H = 12;
const GROUP_H = 16;
const FOOT_Y = 760;
const BOTTOM = FOOT_Y - 8;

const REASON_PDF: Record<CountReason, string> = { count: '', loss: 'spoiled', gift: 'gift' };

interface Layout<T> {
  readonly rowH: number;
  readonly heads: (p: Painter, x: number, y: number) => void;
  readonly row: (p: Painter, item: T, x: number, y: number) => void;
}

/** Groups by kind of produce, keeping the order inside each group. */
function groups<T extends { category: ProduceCategory }>(items: readonly T[]) {
  return PRODUCE_CATEGORIES.map((category) => ({
    category,
    items: items.filter((i) => i.category === category),
  })).filter((g) => g.items.length > 0);
}

function colX(col: number): number {
  return MARGIN + col * (COL_W + GAP);
}

/** Fills two columns a page, new pages as needed. Returns the page count. */
function columns<T extends { category: ProduceCategory }>(
  p: Painter,
  items: readonly T[],
  layout: Layout<T>,
  top: number,
  footer: (page: number) => void,
): number {
  let page = 1;
  let headTop = top;
  layout.heads(p, colX(0), headTop);
  let pageTop = headTop + HEAD_H + 2;
  let col = 0;
  let y = pageTop;
  const nextColumn = () => {
    if (col === 0) {
      col = 1;
    } else {
      footer(page);
      p.doc.addPage();
      page++;
      col = 0;
      headTop = 30;
      pageTop = headTop + HEAD_H + 2;
    }
    layout.heads(p, colX(col), headTop);
    y = pageTop;
  };
  for (const group of groups(items)) {
    let first = true;
    for (const item of group.items) {
      const need = (first ? GROUP_H + 6 : 0) + layout.rowH;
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
      layout.row(p, item, colX(col), y);
      y += layout.rowH;
    }
  }
  footer(page);
  return page;
}

function groupTitle(p: Painter, category: ProduceCategory, more: boolean, x: number, y: number) {
  const title = PRODUCE_CATEGORY_PDF[category] + (more ? ' (cont.)' : '');
  p.text(title, x + 2, y, COL_W - 4, GROUP_H, 7.5, { bold: true, color: BLACK_INK });
  p.hline(x, x + COL_W, y + GROUP_H, BLACK_INK, 0.8);
}

function heading(p: Painter, brand: BrandImages, title: string, line1: string, line2: string) {
  p.image(brand.logoGray ?? null, MARGIN, 28, 96, 40.5);
  const right = { align: 'right' as const };
  p.text(title, MARGIN, 30, CONTENT_W, 18, 15, { ...right, bold: true });
  p.text(line1, MARGIN, 49, CONTENT_W, 12, 9, right);
  p.text(line2, MARGIN, 61, CONTENT_W, 12, 7.5, { ...right, color: GREY });
  p.hline(MARGIN, MARGIN + CONTENT_W, 80, BLACK_INK, 0.8);
}

function footer(p: Painter, label: string, page: number): void {
  p.hline(MARGIN, MARGIN + CONTENT_W, FOOT_Y, RULE, 0.5);
  p.text(`${COMPANY_NAME} · ${label}`, MARGIN, FOOT_Y + 3, CONTENT_W - 60, 12, 7, { color: GREY });
  p.text(`Page ${page}`, MARGIN, FOOT_Y + 3, CONTENT_W, 12, 7, { color: GREY, align: 'right' });
}

// Blank sheet ------------------------------------------------------------------------------------

const SHEET_ROW_H = 15;
const SHEET_PACK_DX = 140;
const SHEET_BOX_W = 46;
/** Right edge of the Base column, a little before the box. */
const SHEET_BASE_W = 18;
const SHEET_BASE_DX = COL_W - SHEET_BOX_W - 6 - SHEET_BASE_W;

/**
 * Every item with an empty box to write the cases in, and lines for who counted, the date and
 * the time. It shows no app quantities, so the count does not lean on them.
 */
export function drawCountSheet(
  doc: jsPDF,
  items: readonly SheetItem[],
  brand: BrandImages,
): number {
  const p = new Painter(doc);
  const count = items.length;
  const anyBase = items.some(
    (i) => !!i.palletBase || (i.brands ?? []).some((b) => sheetBase(i, b) !== null),
  );
  heading(
    p,
    brand,
    COUNT_SHEET_TITLE,
    `Fresh produce · ${count} item${count === 1 ? '' : 's'}`,
    'Count in cases · Write what you see' + (anyBase ? ' · Base = cases per layer' : ''),
  );
  // Who, date and time, to fill in by hand.
  const fields = [
    { label: 'Counted by:', w: 210 },
    { label: 'Date:', w: 150 },
    { label: 'Time:', w: 110 },
  ];
  let x = MARGIN;
  for (const f of fields) {
    p.text(f.label, x, 90, 60, 14, 8.5, { bold: true, color: BLACK_INK });
    const lw = p.doc.getTextWidth(f.label) + 6;
    p.hline(x + lw, x + f.w - 14, 102, BLACK_INK, 0.6);
    x += f.w;
  }
  return columns(
    p,
    withBrands(items, (i) => i.brands ?? []),
    {
      rowH: SHEET_ROW_H,
      heads: (pp, cx, y) => {
        pp.text('Item', cx + 2, y, SHEET_PACK_DX - 8, HEAD_H, 6.5, { color: GREY });
        pp.text('Pack', cx + SHEET_PACK_DX, y, 50, HEAD_H, 6.5, { color: GREY });
        if (anyBase) {
          pp.text('Base', cx + SHEET_BASE_DX, y, SHEET_BASE_W, HEAD_H, 6.5, {
            color: GREY,
            align: 'right',
          });
        }
        pp.text('Cases', cx, y, COL_W, HEAD_H, 6.5, { color: GREY, align: 'right' });
      },
      row: (pp, { item, brand }, cx, y) => {
        // The base of the line, unless it is an item whose brands carry their own.
        const base = brand === null && item.brands?.length ? null : sheetBase(item, brand);
        if (base !== null) {
          pp.text(String(base), cx + SHEET_BASE_DX, y, SHEET_BASE_W, SHEET_ROW_H, 8, {
            bold: true,
            color: BLACK_INK,
            align: 'right',
          });
        }
        if (brand !== null) {
          // One box per brand: the app adds them up.
          pp.text(brand, cx + 14, y, SHEET_BASE_DX - 20, SHEET_ROW_H, 7.5, { color: GREY });
          pp.box(cx + COL_W - SHEET_BOX_W, y + 2, SHEET_BOX_W, SHEET_ROW_H - 4, BLACK_INK, 0.6);
          pp.hline(cx + 12, cx + COL_W, y + SHEET_ROW_H, RULE, 0.4);
          return;
        }
        pp.text(produceName(item), cx + 2, y, SHEET_PACK_DX - 8, SHEET_ROW_H, 8, {
          color: BLACK_INK,
        });
        pp.text(
          item.unit || '—',
          cx + SHEET_PACK_DX,
          y,
          SHEET_BASE_DX - SHEET_PACK_DX - 4,
          SHEET_ROW_H,
          7.5,
          {
            color: GREY,
          },
        );
        // With brands, the cases go in the brand boxes below.
        if (!item.brands?.length) {
          pp.box(cx + COL_W - SHEET_BOX_W, y + 2, SHEET_BOX_W, SHEET_ROW_H - 4, BLACK_INK, 0.6);
        }
        pp.hline(cx, cx + COL_W, y + SHEET_ROW_H, RULE, 0.4);
      },
    },
    114,
    (page) => footer(p, `${COUNT_SHEET_TITLE} · no app quantities`, page),
  );
}

// Result ----------------------------------------------------------------------------------------

const ROW_H = 13;
const COUNT_DX = 150;
const APP_DX = 180;
const DIFF_DX = 214;

function signed(n: number): string {
  return n > 0 ? `+${qtyText(n)}` : `-${qtyText(-n)}`;
}

/** What a count found: counted, what the app said, and the difference, with who and when. */
export function drawCountResult(doc: jsPDF, input: CountResultInput, brand: BrandImages): number {
  const p = new Painter(doc);
  let diffs = 0;
  let short = 0;
  let over = 0;
  for (const l of input.lines) {
    if (l.counted === null || l.initial) continue;
    const d = roundQty(l.counted - l.app);
    if (!d) continue;
    diffs++;
    if (d < 0) short -= d;
    else over += d;
  }
  const closed =
    input.status === 'adjusted' || input.status === 'saved'
      ? ` · ${input.status === 'adjusted' ? 'Adjusted' : 'Kept without adjusting'} by ${input.closedByName}${
          input.closedAt
            ? `, ${input.closedAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
            : ''
        }`
      : ' · Not adjusted yet';
  heading(
    p,
    brand,
    COUNT_RESULT_TITLE,
    `${longDate(input.day)} · Counted by ${input.countedBy}${closed}`,
    `${input.lines.length} of ${input.total} items counted · ${diffs} with difference · ` +
      `Short ${qtyText(roundQty(short))} · Over ${qtyText(roundQty(over))} cases` +
      (input.salesThrough ? ` · QuickBooks sales through ${longDate(input.salesThrough)}` : ''),
  );
  return columns(
    p,
    resultRows(input.lines),
    {
      rowH: ROW_H,
      heads: (pp, cx, y) => {
        const head = { color: GREY };
        pp.text('Item', cx + 2, y, COUNT_DX - 40, HEAD_H, 6.5, head);
        pp.text('Count', cx + COUNT_DX - 30, y, 30, HEAD_H, 6.5, { ...head, align: 'right' });
        pp.text('App', cx + APP_DX - 30, y, 30, HEAD_H, 6.5, { ...head, align: 'right' });
        pp.text('Diff.', cx + DIFF_DX - 30, y, 30, HEAD_H, 6.5, { ...head, align: 'right' });
      },
      row: (pp, row, cx, y) => {
        if ('total' in row) {
          const { name, counted, app } = row.total;
          const d = roundQty(counted - app);
          pp.text(`${name} · total`, cx + 2, y, COUNT_DX - 40, ROW_H, 8, {
            bold: true,
            color: BLACK_INK,
          });
          pp.text(qtyText(counted), cx + COUNT_DX - 30, y, 30, ROW_H, 8.5, {
            bold: true,
            color: BLACK_INK,
            align: 'right',
          });
          pp.text(qtyText(app), cx + APP_DX - 30, y, 30, ROW_H, 8, {
            bold: true,
            color: GREY,
            align: 'right',
          });
          pp.text(d ? signed(d) : '—', cx + DIFF_DX - 30, y, 30, ROW_H, 8.5, {
            bold: true,
            color: BLACK_INK,
            align: 'right',
          });
          pp.hline(cx, cx + COL_W, y + ROW_H, BLACK_INK, 0.8);
          return;
        }
        const { item: l, brand } = row;
        if (brand !== null) {
          const n = l.brands?.find((b) => b.brand === brand)?.counted ?? 0;
          pp.text(brand, cx + 14, y, COUNT_DX - 52, ROW_H, 7, { color: GREY });
          pp.text(qtyText(n), cx + COUNT_DX - 30, y, 30, ROW_H, 7.5, {
            color: GREY,
            align: 'right',
          });
          pp.hline(cx + 12, cx + COL_W, y + ROW_H, RULE, 0.3);
          return;
        }
        const label = produceName({ name: l.name, note: l.note });
        const name = l.unit ? `${label} ${l.unit}` : label;
        pp.text(name, cx + 2, y, COUNT_DX - 40, ROW_H, 8, { color: BLACK_INK });
        pp.text(
          l.counted === null ? '—' : qtyText(l.counted),
          cx + COUNT_DX - 30,
          y,
          30,
          ROW_H,
          8.5,
          {
            bold: true,
            color: BLACK_INK,
            align: 'right',
          },
        );
        pp.text(qtyText(l.app), cx + APP_DX - 30, y, 30, ROW_H, 8, { color: GREY, align: 'right' });
        const d = l.counted === null ? 0 : roundQty(l.counted - l.app);
        const diff = l.initial ? 'Start' : d ? signed(d) : '—';
        pp.text(diff, cx + DIFF_DX - 30, y, 30, ROW_H, 8.5, {
          bold: !!d && !l.initial,
          color: BLACK_INK,
          align: 'right',
        });
        if (d < 0 && !l.initial && REASON_PDF[l.reason]) {
          pp.text(REASON_PDF[l.reason], cx + DIFF_DX + 4, y, COL_W - DIFF_DX - 4, ROW_H, 6.5, {
            color: GREY,
          });
        }
        pp.hline(cx, cx + COL_W, y + ROW_H, RULE, 0.4);
      },
    },
    90,
    (page) => footer(p, `${COUNT_RESULT_TITLE} · ${longDate(input.day)}`, page),
  );
}

/** `Count_Sheet_Elpidio_Jr_2026-12-31.pdf`. */
export function countSheetFileName(date: string): string {
  return `Count_Sheet_Elpidio_Jr_${date}.pdf`;
}

/** `Physical_Count_Elpidio_Jr_2026-12-31.pdf`. */
export function countResultFileName(date: string): string {
  return `Physical_Count_Elpidio_Jr_${date}.pdf`;
}

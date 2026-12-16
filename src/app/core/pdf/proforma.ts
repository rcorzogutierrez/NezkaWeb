import type { jsPDF } from 'jspdf';
import { type Client, clientLocation } from '../clients/client';
import {
  type Estimate,
  type EstimateLine,
  isProduceLine,
  lineTotal,
  longDate,
  totals,
} from '../estimates/estimate';
import { unitPrice } from '../products/product';
import {
  BLUE,
  type BrandImages,
  CONTENT_BOTTOM,
  FOB_NOTE,
  FOB_NOTE_NEZKA,
  CONTENT_W,
  GREEN,
  INK,
  MARGIN,
  MUTED,
  PACA_TEXT,
  PAGE_W,
  Painter,
  type PdfImage,
  ROW_ALT,
  WHITE,
  COMPANY_NAME,
  companyHeading,
  money,
  pageFrame,
} from './pdf-kit';

/** What an invoice adds to the proforma's data. */
export interface InvoiceExtras {
  readonly poNumber: string;
  readonly terms: string;
  /** ISO date. */
  readonly dueDate: string;
  readonly shipTo: string;
}

export interface ProformaInput {
  /** For an invoice, `number` and `date` are the invoice's. */
  readonly estimate: Estimate;
  readonly client: Client | null;
  /** Product photos by product id. */
  readonly photos: ReadonlyMap<string, PdfImage>;
  /** Present when the document is an invoice instead of a proforma. */
  readonly invoice?: InvoiceExtras;
}

const PHOTO_BOX = { w: 32, h: 30 };
const HEADER_H = 29;
const TOTALS_W = 216;
const TOTALS_ROW_H = 18;
const TOTAL_BAND_H = 27;
const TEXT = 8;

type ColumnKey = 'photo' | 'desc' | 'upc' | 'size' | 'pack' | 'box' | 'unit' | 'price' | 'total';

interface Column {
  readonly key: ColumnKey;
  readonly title: string[];
  readonly x: number;
  readonly w: number;
  readonly align: 'left' | 'center' | 'right';
}

/** Columns of the reference proforma PF-2026-1028, plus the price per unit. */
const COLUMNS: readonly Column[] = [
  { key: 'photo', title: ['PHOTO'], x: MARGIN, w: 46, align: 'center' },
  { key: 'desc', title: ['REF. / ITEM DESCRIPTION'], x: 86, w: 142, align: 'left' },
  { key: 'upc', title: ['UPC'], x: 232, w: 66, align: 'left' },
  { key: 'size', title: ['ITEM SIZE', 'UNIT'], x: 300, w: 52, align: 'left' },
  { key: 'pack', title: ['PACK'], x: 354, w: 44, align: 'center' },
  { key: 'box', title: ['BOX'], x: 400, w: 30, align: 'center' },
  { key: 'unit', title: ['FOB PRICE', 'PER UNIT'], x: 430, w: 43, align: 'right' },
  { key: 'price', title: ['FOB PRICE', 'PER BOX'], x: 473, w: 46, align: 'right' },
  { key: 'total', title: ['TOTAL'], x: 519, w: 54, align: 'right' },
];

type ProduceKey = 'code' | 'name' | 'unit' | 'qty' | 'rate' | 'amount';

interface ProduceColumn {
  readonly key: ProduceKey;
  readonly title: string;
  readonly x: number;
  readonly w: number;
  readonly align: 'left' | 'center' | 'right';
}

/** Fresh produce goes in its own table, like the company's invoice: item, qty, rate, amount. */
const PRODUCE_COLUMNS: readonly ProduceColumn[] = [
  { key: 'code', title: 'ITEM', x: MARGIN + 6, w: 56, align: 'left' },
  { key: 'name', title: 'FRESH PRODUCE DESCRIPTION', x: 102, w: 226, align: 'left' },
  { key: 'unit', title: 'PACK / UNIT', x: 332, w: 84, align: 'left' },
  { key: 'qty', title: 'QTY', x: 418, w: 40, align: 'center' },
  { key: 'rate', title: 'RATE', x: 460, w: 54, align: 'right' },
  { key: 'amount', title: 'AMOUNT', x: 514, w: 62, align: 'right' },
];
const PRODUCE_ROW_H = 20;

function produceCell(key: ProduceKey) {
  const c = PRODUCE_COLUMNS.find((col) => col.key === key)!;
  return { x: c.x, w: c.w - (c.align === 'right' ? 6 : 0), align: c.align };
}

/** The cell's box; right-aligned columns keep 4 pt from the next one. */
function cell(cols: readonly Column[], key: ColumnKey) {
  const c = cols.find((col) => col.key === key)!;
  return { x: c.x, w: c.w - (c.align === 'right' ? 4 : 0), align: c.align };
}

interface Row {
  readonly line: EstimateLine;
  readonly photo: PdfImage | null;
  readonly desc: string[];
  readonly prefixW: number;
  readonly height: number;
}

/** Draws one estimate, starting on the current page. Returns the pages it used. */
export function drawProforma(doc: jsPDF, input: ProformaInput, brand: BrandImages): number {
  const p = new Painter(doc);
  const { estimate } = input;
  const label = estimate.clientName;
  const cols = COLUMNS;
  const rows = estimate.lines
    .filter((l) => !isProduceLine(l))
    .map((line) => measure(p, cols, line, input.photos));
  const fresh = estimate.lines.filter(isProduceLine);
  const note = rows.length ? (fresh.length ? FOB_NOTE_NEZKA : FOB_NOTE) : '';

  let page = 1;
  pageFrame(p, page, label, note);
  companyHeading(p, brand);
  let y = letterhead(p, input) + 14;
  if (input.invoice) y = invoiceStrip(p, input.invoice, y) + 14;
  if (rows.length) {
    y = tableHeader(p, cols, y);
    rows.forEach((row, index) => {
      if (y + row.height > CONTENT_BOTTOM) {
        doc.addPage();
        pageFrame(p, ++page, label, note);
        y = tableHeader(p, cols, 30);
      }
      tableRow(p, cols, row, y, index % 2 === 1);
      y += row.height;
    });
  }
  if (fresh.length) {
    if (rows.length) y += 16;
    if (y + HEADER_H + PRODUCE_ROW_H > CONTENT_BOTTOM) {
      doc.addPage();
      pageFrame(p, ++page, label, note);
      y = 30;
    }
    y = produceHeader(p, y);
    fresh.forEach((line, index) => {
      if (y + PRODUCE_ROW_H > CONTENT_BOTTOM) {
        doc.addPage();
        pageFrame(p, ++page, label, note);
        y = produceHeader(p, 30);
      }
      produceRow(p, line, y, index % 2 === 1);
      y += PRODUCE_ROW_H;
    });
  }
  if (y + closingHeight(p, estimate) > CONTENT_BOTTOM) {
    doc.addPage();
    pageFrame(p, ++page, label, note);
    y = 30;
  }
  closing(p, estimate, y + 18);
  return page;
}

function measure(
  p: Painter,
  cols: readonly Column[],
  line: EstimateLine,
  photos: ProformaInput['photos'],
): Row {
  const photo = (line.productId && photos.get(line.productId)) || null;
  let photoH = 0;
  if (photo)
    photoH = photo.height * Math.min(PHOTO_BOX.w / photo.width, PHOTO_BOX.h / photo.height);
  const { w } = cell(cols, 'desc');
  let prefixW = 0;
  if (line.ref) {
    p.font(TEXT, true);
    prefixW = p.doc.getTextWidth(`${line.ref}. `);
  }
  const desc = p.lines(line.description, w - prefixW, TEXT);
  const textH = Painter.height(desc.length, TEXT);
  return { line, photo, desc, prefixW, height: Math.max(21, photoH + 8, textH + 10) };
}

/** P.O., terms, due date and ship to, under the letterhead of an invoice. */
function invoiceStrip(p: Painter, invoice: InvoiceExtras, top: number): number {
  const cells: [string, string, number][] = [
    ['P.O. NO.', invoice.poNumber || '—', 0.16],
    ['TERMS', invoice.terms || '—', 0.16],
    ['DUE DATE', longDate(invoice.dueDate), 0.2],
    ['SHIP TO', invoice.shipTo || 'Same as customer', 0.48],
  ];
  const h = 32;
  let x = MARGIN;
  for (const [label, value, share] of cells) {
    const w = CONTENT_W * share;
    p.fill(x, top, w - 1.5, h, ROW_ALT);
    p.text(label, x + 11, top + 4, w - 22, 10, 7, { bold: true, color: BLUE });
    p.text(value, x + 11, top + 15, w - 22, 12, TEXT, { bold: label !== 'SHIP TO' });
    x += w;
  }
  return top + h;
}

function letterhead(p: Painter, input: ProformaInput): number {
  const { estimate, client } = input;
  const top = 117;
  const customer: string[] = [];
  if (client) {
    customer.push(client.branch, client.address, clientLocation(client), client.country);
    customer.push([client.phone, client.email].filter(Boolean).join(' · '));
  } else if (estimate.clientBranch) {
    customer.push(estimate.clientBranch);
  }
  const customerLines = customer.filter(Boolean);
  const name = client?.name || estimate.clientName;
  const reference = estimate.reference.trim() || '—';
  const widths = [CONTENT_W * 0.44, CONTENT_W * 0.3, CONTENT_W * 0.26];
  const refLines = p.lines(reference, widths[1] - 22, TEXT);
  const refH = Painter.height(refLines.length, TEXT);
  const height = Math.max(52, 36 + 11 * customerLines.length + 10, 24 + refH + 10);

  let x = MARGIN;
  for (const w of widths) {
    p.fill(x, top, w - 1.5, height, ROW_ALT);
    x += w;
  }

  x = MARGIN + 11;
  p.text('CUSTOMER', x, top + 10, 200, 10, 7, { bold: true, color: BLUE });
  p.text(name, x, top + 24, widths[0] - 22, 12, 8.5, { bold: true });
  customerLines.forEach((line, i) =>
    p.text(line, x, top + 36 + i * 11, widths[0] - 22, 11, TEXT, { color: MUTED }),
  );

  x = MARGIN + widths[0] + 11;
  p.text('REFERENCE', x, top + 10, 200, 10, 7, { bold: true, color: BLUE });
  p.paragraph(refLines, x, top + 25, TEXT);

  x = MARGIN + widths[0] + widths[1] + 11;
  p.text('INVOICE', x, top + 10, 200, 10, 7, {
    bold: true,
    color: BLUE,
  });
  p.text(estimate.number, x, top + 24, widths[2] - 22, 12, 8.5, { bold: true });
  p.text(longDate(estimate.date), x, top + 36, widths[2] - 22, 11, TEXT, { color: MUTED });
  return top + height;
}

function tableHeader(p: Painter, cols: readonly Column[], y: number): number {
  p.fill(MARGIN, y, CONTENT_W, HEADER_H, BLUE);
  cols.forEach((c) => {
    const { x, w, align } = cell(cols, c.key);
    const lineH = 7.6;
    const start = y + (HEADER_H - c.title.length * lineH) / 2;
    c.title.forEach((t, j) =>
      p.text(t, x, start + j * lineH, w, lineH, 7, { bold: true, color: WHITE, align }),
    );
  });
  return y + HEADER_H;
}

function produceHeader(p: Painter, y: number): number {
  p.fill(MARGIN, y, CONTENT_W, HEADER_H, GREEN);
  for (const c of PRODUCE_COLUMNS) {
    const { x, w, align } = produceCell(c.key);
    p.text(c.title, x, y, w, HEADER_H, 7, { bold: true, color: WHITE, align });
  }
  return y + HEADER_H;
}

function produceRow(p: Painter, line: EstimateLine, y: number, shaded: boolean): void {
  const h = PRODUCE_ROW_H;
  if (shaded) p.fill(MARGIN, y, CONTENT_W, h, ROW_ALT);
  p.hline(MARGIN, PAGE_W - MARGIN, y + h);
  const at = (key: ProduceKey, value: string, opts: { bold?: boolean; color?: string } = {}) => {
    const c = produceCell(key);
    p.text(value, c.x, y, c.w, h, TEXT, { ...opts, align: c.align });
  };
  at('code', line.ref, { bold: true });
  at('name', line.description);
  at('unit', line.size, { color: MUTED });
  at('qty', line.boxes.toLocaleString('en-US'), { bold: true });
  at('rate', money(line.pricePerBox));
  at('amount', money(lineTotal(line)), { bold: true });
}

function tableRow(p: Painter, cols: readonly Column[], row: Row, y: number, shaded: boolean): void {
  const { line } = row;
  const h = row.height;
  if (shaded) p.fill(MARGIN, y, CONTENT_W, h, ROW_ALT);
  p.hline(MARGIN, PAGE_W - MARGIN, y + h);

  const photo = cell(cols, 'photo');
  p.image(
    row.photo,
    photo.x + (photo.w - PHOTO_BOX.w) / 2,
    y + (h - PHOTO_BOX.h) / 2,
    PHOTO_BOX.w,
    PHOTO_BOX.h,
  );

  // Bold "01." followed by the description, wrapping inside the column.
  const desc = cell(cols, 'desc');
  const textH = Painter.height(row.desc.length, TEXT);
  const top = y + (h - textH) / 2;
  if (line.ref) p.text(`${line.ref}.`, desc.x, top, 40, TEXT * 1.2, TEXT, { bold: true });
  p.paragraph(row.desc, desc.x + row.prefixW, top + 0.6, TEXT);

  const at = (
    key: ColumnKey,
    value: string,
    size: number,
    opts: { bold?: boolean; color?: string },
  ) => {
    const c = cell(cols, key);
    p.text(value, c.x, y, c.w, h, size, { ...opts, align: c.align });
  };
  at('upc', line.upc, 7.4, {});
  at('size', line.size, 7.4, { color: MUTED });
  at('pack', line.pack, TEXT, {});
  at('box', line.boxes.toLocaleString('en-US'), TEXT, { bold: true });
  const unit = unitPrice(line);
  at('unit', unit ? money(unit) : '—', TEXT, { color: MUTED });
  at('price', money(line.pricePerBox), TEXT, {});
  at('total', money(lineTotal(line)), TEXT, { bold: true });
}

function notesLines(p: Painter, estimate: Estimate): string[] {
  const notes = estimate.notes.trim();
  return notes ? p.lines(notes, CONTENT_W - TOTALS_W - 30, TEXT) : [];
}

/** Rows above the TOTAL band: what was quoted, split by kind when there is produce. */
function totalsRows(estimate: Estimate): [string, string][] {
  const count = estimate.lines.length;
  const sums = totals(estimate.lines);
  const qty = (n: number) => n.toLocaleString('en-US');
  if (!sums.produce.count) {
    return [
      ['Items quoted', `${count} of ${count}`],
      ['Boxes', qty(sums.nezka.quantity)],
      ['Subtotal', money(estimate.total)],
    ];
  }
  const rows: [string, string][] = [['Items quoted', `${count} of ${count}`]];
  if (sums.nezka.count) {
    rows.push([`Nezka groceries · ${qty(sums.nezka.quantity)} boxes`, money(sums.nezka.total)]);
  }
  rows.push([`Fresh produce · ${qty(sums.produce.quantity)} units`, money(sums.produce.total)]);
  return rows;
}

function pacaLines(p: Painter, estimate: Estimate): string[] {
  return estimate.lines.some(isProduceLine) ? p.lines(PACA_TEXT, CONTENT_W - 20, 7.4) : [];
}

function closingHeight(p: Painter, estimate: Estimate): number {
  const totalsH = totalsRows(estimate).length * TOTALS_ROW_H + TOTAL_BAND_H;
  const lines = notesLines(p, estimate);
  const notesH = lines.length ? 14 + Painter.height(lines.length, TEXT) : 0;
  const paca = pacaLines(p, estimate);
  const pacaH = paca.length ? 22 + Painter.height(paca.length, 7.4) : 0;
  return 18 + Math.max(totalsH, notesH) + pacaH + 70;
}

function closing(p: Painter, estimate: Estimate, y: number): void {
  const x = PAGE_W - MARGIN - TOTALS_W;
  const rows = totalsRows(estimate);
  rows.forEach(([label, value], i) => {
    const ry = y + i * TOTALS_ROW_H;
    p.text(label, x + 9, ry, TOTALS_W - 18, TOTALS_ROW_H, TEXT);
    p.text(value, x + 9, ry, TOTALS_W - 18, TOTALS_ROW_H, TEXT, { align: 'right' });
    if (i < rows.length - 1) p.hline(x + 9, x + TOTALS_W - 4, ry + TOTALS_ROW_H);
  });
  const bandY = y + rows.length * TOTALS_ROW_H + 2;
  p.fill(x, bandY, TOTALS_W, TOTAL_BAND_H, BLUE);
  p.text('TOTAL USD', x + 9, bandY, TOTALS_W - 18, TOTAL_BAND_H, 10, { bold: true, color: WHITE });
  p.text(money(estimate.total), x + 9, bandY, TOTALS_W - 18, TOTAL_BAND_H, 11, {
    bold: true,
    color: WHITE,
    align: 'right',
  });
  let bottom = bandY + TOTAL_BAND_H;

  const lines = notesLines(p, estimate);
  if (lines.length) {
    p.text('NOTES', MARGIN, y, 200, 10, 7, { bold: true, color: BLUE });
    p.paragraph(lines, MARGIN, y + 14, TEXT);
    bottom = Math.max(bottom, y + 14 + Painter.height(lines.length, TEXT));
  }

  const paca = pacaLines(p, estimate);
  if (paca.length) {
    const h = Painter.height(paca.length, 7.4) + 12;
    p.fill(MARGIN, bottom + 14, CONTENT_W, h, '#e5f4eb');
    p.paragraph(paca, MARGIN + 10, bottom + 20, 7.4);
    bottom += 14 + h;
  }

  const signY = bottom + 50;
  p.hline(MARGIN, MARGIN + 150, signY - 2, INK, 0.6);
  p.text(`${COMPANY_NAME} · Authorized signature`, MARGIN, signY + 1, 300, 11, TEXT, {
    color: MUTED,
  });
}

import type { jsPDF } from 'jspdf';
import { clientLocation } from '../clients/client';
import {
  type EstimateLine,
  displayDate,
  isProduceLine,
  lineTotal,
  totals,
} from '../estimates/estimate';
import {
  BLACK,
  type BrandImages,
  COMPANY_LINES,
  COMPANY_NAME,
  CONTENT_W,
  FOOTER_Y,
  MARGIN,
  PACA_TEXT,
  PAGE_W,
  Painter,
} from './pdf-kit';
import type { ProformaInput } from './proforma';

/**
 * The black and white proforma: no photos, no color fills, grey logo. Laid out like the
 * company's paper invoice (Bill To, Item, Qty, Description, Rate, Amount) to save ink.
 */
const TEXT = 7.6;
const HEAD_H = 18;
const BOTTOM = FOOTER_Y - 10;

type Key = 'item' | 'qty' | 'unit' | 'desc' | 'rate' | 'amount';

interface Column {
  readonly key: Key;
  readonly title: string;
  readonly x: number;
  readonly w: number;
  readonly align: 'left' | 'center' | 'right';
}

const COLUMNS: readonly Column[] = [
  { key: 'item', title: 'Item', x: MARGIN, w: 50, align: 'left' },
  { key: 'qty', title: 'Qty', x: MARGIN + 50, w: 40, align: 'right' },
  { key: 'unit', title: 'Unit', x: MARGIN + 90, w: 52, align: 'left' },
  { key: 'desc', title: 'Description', x: MARGIN + 142, w: 268, align: 'left' },
  { key: 'rate', title: 'Rate', x: MARGIN + 410, w: 56, align: 'right' },
  { key: 'amount', title: 'Amount', x: MARGIN + 466, w: CONTENT_W - 466, align: 'right' },
];

function inner(c: Column) {
  return { x: c.x + 5, w: c.w - 10 };
}

/** Nezka lines read as on the paper invoice: name, size × pack and the UPC. */
function describe(line: EstimateLine): string {
  if (isProduceLine(line)) return line.description.toUpperCase();
  const size = [line.size, line.pack].filter(Boolean).join(' x ');
  return [line.description, size, line.upc ? `UPC ${line.upc}` : ''].filter(Boolean).join(' · ');
}

interface Row {
  readonly line: EstimateLine;
  readonly desc: string[];
  readonly height: number;
}

/** Draws one estimate in black and white, starting on the current page. Returns its pages. */
export function drawSimpleProforma(doc: jsPDF, input: ProformaInput, brand: BrandImages): number {
  const p = new Painter(doc);
  const { estimate } = input;
  const label = estimate.clientName;
  const fresh = estimate.lines.filter(isProduceLine);
  const ordered = [...estimate.lines.filter((l) => !isProduceLine(l)), ...fresh];
  const rows: Row[] = ordered.map((line) => {
    const desc = p.lines(describe(line), inner(COLUMNS[3]).w, TEXT);
    return { line, desc, height: Math.max(17, Painter.height(desc.length, TEXT) + 8) };
  });

  let page = 1;
  footer(p, page, label);
  let y = heading(p, input, brand);
  y = addresses(p, input, y + 14);
  if (input.invoice) y = invoiceTable(p, input, y + 10);
  y += 14;
  let tableTop = y;
  y = header(p, y);
  for (const row of rows) {
    if (y + row.height > BOTTOM) {
      columnLines(p, tableTop, y);
      p.box(MARGIN, tableTop, CONTENT_W, y - tableTop);
      doc.addPage();
      footer(p, ++page, label);
      tableTop = 30;
      y = header(p, tableTop);
    }
    drawRow(p, row, y);
    y += row.height;
  }

  // Leave the table open down to the totals, like the printed form, when there is room.
  const paca = fresh.length ? p.lines(PACA_TEXT, CONTENT_W - 20, 6.8) : [];
  const notes = estimate.notes.trim() ? p.lines(estimate.notes.trim(), CONTENT_W - 20, TEXT) : [];
  const endH =
    24 +
    (notes.length ? 18 + Painter.height(notes.length, TEXT) : 0) +
    (paca.length ? 18 + Painter.height(paca.length, 6.8) + 10 : 0) +
    46;
  if (y + endH > BOTTOM) {
    columnLines(p, tableTop, y);
    p.box(MARGIN, tableTop, CONTENT_W, y - tableTop);
    doc.addPage();
    footer(p, ++page, label);
    tableTop = 30;
    y = header(p, tableTop);
  }
  const fill = Math.max(y, Math.min(BOTTOM - endH, y + 160));
  columnLines(p, tableTop, fill);
  y = fill;

  // Total row, inside the same box.
  const sums = totals(estimate.lines);
  const parts: string[] = [];
  if (sums.nezka.count) parts.push(`${sums.nezka.quantity.toLocaleString('en-US')} boxes`);
  if (sums.produce.count) {
    parts.push(`${sums.produce.quantity.toLocaleString('en-US')} units produce`);
  }
  p.hline(MARGIN, PAGE_W - MARGIN, y, BLACK);
  p.text(parts.join(' · '), MARGIN + 6, y, 300, 24, TEXT);
  const rate = COLUMNS[4];
  p.vline(rate.x, y, y + 24);
  p.text('Total', rate.x + 5, y, rate.w - 10, 24, 10, { bold: true });
  p.text(money(estimate.total), rate.x + 5, y, PAGE_W - MARGIN - rate.x - 10, 24, 10, {
    bold: true,
    align: 'right',
  });
  y += 24;
  p.box(MARGIN, tableTop, CONTENT_W, y - tableTop);

  if (notes.length) {
    p.text('Notes', MARGIN, y + 8, 100, 10, TEXT, { bold: true });
    p.paragraph(notes, MARGIN, y + 20, TEXT);
    y += 18 + Painter.height(notes.length, TEXT);
  }
  if (paca.length) {
    const h = Painter.height(paca.length, 6.8) + 10;
    const top = y + 12;
    doc.setDrawColor(BLACK);
    doc.setLineWidth(0.6);
    doc.roundedRect(MARGIN, top, CONTENT_W, h, 5, 5, 'S');
    p.paragraph(paca, MARGIN + 10, top + 5, 6.8);
    y = top + h;
  }
  const signY = y + 38;
  p.hline(MARGIN, MARGIN + 150, signY, BLACK);
  p.text('Received by', MARGIN, signY + 2, 150, 11, TEXT);
  p.hline(MARGIN + 200, MARGIN + 290, signY, BLACK);
  p.text('Date', MARGIN + 200, signY + 2, 90, 11, TEXT);
  return page;
}

function money(value: number): string {
  return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

function plain(value: number): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function footer(p: Painter, page: number, label: string): void {
  p.hline(MARGIN, PAGE_W - MARGIN, FOOTER_Y, BLACK, 0.4);
  const y = FOOTER_Y + 4;
  p.text(`${COMPANY_NAME.toUpperCase()}  |  ${label}`, MARGIN, y, CONTENT_W - 60, 14, 6.5);
  p.text(`Page ${page}`, MARGIN, y, CONTENT_W, 14, 6.5, { align: 'right' });
}

/** Grey logo and address on the left; PROFORMA with its date and number on the right. */
function heading(p: Painter, input: ProformaInput, brand: BrandImages): number {
  const { estimate } = input;
  const title = input.invoice ? 'INVOICE' : 'PROFORMA';
  p.image(brand.logoGray ?? null, MARGIN, 30, 120, 50.6);
  const x = MARGIN + 132;
  p.text(COMPANY_NAME.toUpperCase(), x, 32, 220, 12, 9, { bold: true });
  COMPANY_LINES.forEach((line, i) => p.text(line, x, 45 + i * 10.5, 220, 11, 7.5));

  const right = PAGE_W - MARGIN;
  p.text(title, right - 200, 28, 200, 18, 15, { bold: true, align: 'right' });
  const w = 82;
  const bx = right - 2 * w;
  const top = 52;
  p.box(bx, top, 2 * w, 32);
  p.hline(bx, right, top + 14, BLACK);
  p.vline(bx + w, top, top + 32);
  p.text('Date', bx, top, w, 14, 7.5, { bold: true, align: 'center' });
  p.text(`${input.invoice ? 'Invoice' : 'Proforma'} #`, bx + w, top, w, 14, 7.5, {
    bold: true,
    align: 'center',
  });
  p.text(displayDate(estimate.date, 'en'), bx, top + 14, w, 18, 8, { align: 'center' });
  p.text(estimate.number, bx + w, top + 14, w, 18, 8, { align: 'center' });
  return 92;
}

/** P.O., Terms, Due Date and Estimate, on the right under the addresses, like the paper one. */
function invoiceTable(p: Painter, input: ProformaInput, y: number): number {
  const invoice = input.invoice!;
  const cells: [string, string][] = [
    ['P.O. No.', invoice.poNumber],
    ['Terms', invoice.terms],
    ['Due Date', displayDate(invoice.dueDate, 'en')],
    ['Estimate', invoice.estimateNumber],
  ];
  const w = 78;
  const x0 = PAGE_W - MARGIN - cells.length * w;
  p.box(x0, y, cells.length * w, 32);
  p.hline(x0, PAGE_W - MARGIN, y + 14, BLACK);
  cells.forEach(([label, value], i) => {
    const x = x0 + i * w;
    if (i) p.vline(x, y, y + 32);
    p.text(label, x, y, w, 14, 7.5, { bold: true, align: 'center' });
    p.text(value, x + 3, y + 14, w - 6, 18, 8, { align: 'center' });
  });
  return y + 32;
}

/** Bill To and Reference (or Ship To, on an invoice) boxes. */
function addresses(p: Painter, input: ProformaInput, y: number): number {
  const { estimate, client } = input;
  const lines: string[] = [];
  const name = client?.name || estimate.clientName;
  lines.push(name.toUpperCase());
  if (client) {
    lines.push(...[client.branch, client.address, clientLocation(client)].filter(Boolean));
  } else if (estimate.clientBranch) {
    lines.push(estimate.clientBranch);
  }
  const gap = 18;
  const w = (CONTENT_W - gap) / 2;
  const second = input.invoice
    ? input.invoice.shipTo.trim() || 'Same as Bill To'
    : estimate.reference.trim() || '—';
  const ref = p.lines(second, w - 12, TEXT);
  const bodyH = Math.max(40, lines.length * 10.5 + 10, Painter.height(ref.length, TEXT) + 10);
  const boxes: [number, string][] = [
    [MARGIN, 'Bill To'],
    [MARGIN + w + gap, input.invoice ? 'Ship To' : 'Reference'],
  ];
  for (const [x, title] of boxes) {
    p.box(x, y, w, 14 + bodyH);
    p.hline(x, x + w, y + 14, BLACK);
    p.text(title, x + 6, y, w - 12, 14, 7.5, { bold: true });
  }
  lines.forEach((line, i) => p.text(line, MARGIN + 6, y + 19 + i * 10.5, w - 12, 10.5, TEXT));
  p.paragraph(ref, MARGIN + w + gap + 6, y + 20, TEXT);
  return y + 14 + bodyH;
}

function header(p: Painter, y: number): number {
  for (const c of COLUMNS) {
    const { x, w } = inner(c);
    p.text(c.title, x, y, w, HEAD_H, 7.5, { bold: true, align: c.align });
  }
  p.hline(MARGIN, PAGE_W - MARGIN, y + HEAD_H, BLACK);
  return y + HEAD_H;
}

function columnLines(p: Painter, top: number, bottom: number): void {
  for (const c of COLUMNS.slice(1)) p.vline(c.x, top, bottom);
}

function drawRow(p: Painter, row: Row, y: number): void {
  const { line } = row;
  const at = (key: Key, value: string) => {
    const c = COLUMNS.find((col) => col.key === key)!;
    const { x, w } = inner(c);
    p.text(value, x, y + 2, w, 13, TEXT, { align: c.align });
  };
  at('item', line.ref);
  at('qty', line.boxes.toLocaleString('en-US'));
  at('unit', isProduceLine(line) ? line.size : 'box');
  const desc = inner(COLUMNS[3]);
  p.paragraph(row.desc, desc.x, y + 4.5, TEXT);
  at('rate', plain(line.pricePerBox));
  at('amount', plain(lineTotal(line)));
}

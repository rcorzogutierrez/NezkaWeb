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
  FOB_NOTE,
  FOB_NOTE_NEZKA,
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
const TEXT = 9.5;
const LABEL = 9;
const PACA = 8;
const HEAD_H = 20;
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
    return { line, desc, height: Math.max(20, Painter.height(desc.length, TEXT) + 9) };
  });

  // Nezka prices are FOB; the Rate column says so only when no produce shares it.
  const nezka = ordered.length > fresh.length;
  const note = nezka ? (fresh.length ? FOB_NOTE_NEZKA : FOB_NOTE) : '';
  const rateTitle = nezka && !fresh.length ? 'FOB Rate' : 'Rate';

  let page = 1;
  footer(p, page, label, note);
  let y = heading(p, input, brand);
  y = addresses(p, input, y + 14);
  if (input.invoice) y = invoiceTable(p, input, y + 10);
  y += 14;
  let tableTop = y;
  y = header(p, y, rateTitle);
  for (const row of rows) {
    if (y + row.height > BOTTOM) {
      columnLines(p, tableTop, y);
      p.box(MARGIN, tableTop, CONTENT_W, y - tableTop);
      doc.addPage();
      footer(p, ++page, label, note);
      tableTop = 30;
      y = header(p, tableTop, rateTitle);
    }
    drawRow(p, row, y);
    y += row.height;
  }

  // Leave the table open down to the totals at the foot of the page, like the printed form.
  const paca = fresh.length ? p.lines(PACA_TEXT, CONTENT_W - 20, PACA) : [];
  const notes = estimate.notes.trim() ? p.lines(estimate.notes.trim(), CONTENT_W - 20, TEXT) : [];
  const endH =
    28 +
    (notes.length ? 20 + Painter.height(notes.length, TEXT) : 0) +
    (paca.length ? 12 + Painter.height(paca.length, PACA) + 12 : 0) +
    44;
  if (y + endH > BOTTOM) {
    columnLines(p, tableTop, y);
    p.box(MARGIN, tableTop, CONTENT_W, y - tableTop);
    doc.addPage();
    footer(p, ++page, label, note);
    tableTop = 30;
    y = header(p, tableTop, rateTitle);
  }
  const fill = Math.max(y, BOTTOM - endH);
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
  p.text(parts.join(' · '), MARGIN + 6, y, 300, 28, TEXT);
  const rate = COLUMNS[4];
  p.vline(rate.x, y, y + 28);
  p.text('Total', rate.x + 5, y, rate.w - 10, 28, 13, { bold: true });
  p.text(money(estimate.total), rate.x + 5, y, PAGE_W - MARGIN - rate.x - 10, 28, 13, {
    bold: true,
    align: 'right',
  });
  y += 28;
  p.box(MARGIN, tableTop, CONTENT_W, y - tableTop);

  if (notes.length) {
    p.text('Notes', MARGIN, y + 8, 100, 12, TEXT, { bold: true });
    p.paragraph(notes, MARGIN, y + 22, TEXT);
    y += 20 + Painter.height(notes.length, TEXT);
  }
  if (paca.length) {
    const h = Painter.height(paca.length, PACA) + 12;
    const top = y + 12;
    doc.setDrawColor(BLACK);
    doc.setLineWidth(0.6);
    doc.roundedRect(MARGIN, top, CONTENT_W, h, 5, 5, 'S');
    p.paragraph(paca, MARGIN + 10, top + 6, PACA);
    y = top + h;
  }
  const signY = y + 30;
  p.hline(MARGIN, MARGIN + 180, signY, BLACK);
  p.text('Received by', MARGIN, signY + 2, 180, 12, TEXT);
  p.hline(MARGIN + 230, MARGIN + 340, signY, BLACK);
  p.text('Date', MARGIN + 230, signY + 2, 110, 12, TEXT);
  return page;
}

function money(value: number): string {
  return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

function plain(value: number): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function footer(p: Painter, page: number, label: string, note: string): void {
  p.hline(MARGIN, PAGE_W - MARGIN, FOOTER_Y, BLACK, 0.4);
  const y = FOOTER_Y + 4;
  const labelW = note ? 250 : CONTENT_W - 60;
  p.text(`${COMPANY_NAME.toUpperCase()}  |  ${label}`, MARGIN, y, labelW, 14, 7.5);
  if (note) p.text(note, MARGIN, y, CONTENT_W - 44, 14, 7.5, { bold: true, align: 'right' });
  p.text(`Page ${page}`, MARGIN, y, CONTENT_W, 14, 7.5, { align: 'right' });
}

/** Grey logo and address on the left; INVOICE with its date and number on the right. */
function heading(p: Painter, input: ProformaInput, brand: BrandImages): number {
  const { estimate } = input;
  p.image(brand.logoGray ?? null, MARGIN, 30, 120, 50.6);
  const x = MARGIN + 132;
  p.text(COMPANY_NAME.toUpperCase(), x, 30, 240, 14, 11, { bold: true });
  COMPANY_LINES.forEach((line, i) => p.text(line, x, 45 + i * 12, 240, 12, LABEL));

  const right = PAGE_W - MARGIN;
  p.text('INVOICE', right - 200, 26, 200, 22, 18, { bold: true, align: 'right' });
  const w = 90;
  const bx = right - 2 * w;
  const top = 54;
  p.box(bx, top, 2 * w, 38);
  p.hline(bx, right, top + 16, BLACK);
  p.vline(bx + w, top, top + 38);
  p.text('Date', bx, top, w, 16, LABEL, { bold: true, align: 'center' });
  p.text('Invoice #', bx + w, top, w, 16, LABEL, {
    bold: true,
    align: 'center',
  });
  p.text(displayDate(estimate.date, 'en'), bx, top + 16, w, 22, TEXT, { align: 'center' });
  p.text(estimate.number, bx + w, top + 16, w, 22, TEXT, { align: 'center' });
  return 96;
}

/** P.O., Terms and Due Date, on the right under the addresses, like the paper one. */
function invoiceTable(p: Painter, input: ProformaInput, y: number): number {
  const invoice = input.invoice!;
  const cells: [string, string][] = [
    ['P.O. No.', invoice.poNumber],
    ['Terms', invoice.terms],
    ['Due Date', displayDate(invoice.dueDate, 'en')],
  ];
  const w = 90;
  const x0 = PAGE_W - MARGIN - cells.length * w;
  p.box(x0, y, cells.length * w, 38);
  p.hline(x0, PAGE_W - MARGIN, y + 16, BLACK);
  cells.forEach(([label, value], i) => {
    const x = x0 + i * w;
    if (i) p.vline(x, y, y + 38);
    p.text(label, x, y, w, 16, LABEL, { bold: true, align: 'center' });
    p.text(value, x + 3, y + 16, w - 6, 22, TEXT, { align: 'center' });
  });
  return y + 38;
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
  const bodyH = Math.max(52, lines.length * 12.5 + 12, Painter.height(ref.length, TEXT) + 12);
  const boxes: [number, string][] = [
    [MARGIN, 'Bill To'],
    [MARGIN + w + gap, input.invoice ? 'Ship To' : 'Reference'],
  ];
  for (const [x, title] of boxes) {
    p.box(x, y, w, 16 + bodyH);
    p.hline(x, x + w, y + 16, BLACK);
    p.text(title, x + 6, y, w - 12, 16, LABEL, { bold: true });
  }
  lines.forEach((line, i) => p.text(line, MARGIN + 6, y + 21 + i * 12.5, w - 12, 12.5, TEXT));
  p.paragraph(ref, MARGIN + w + gap + 6, y + 23, TEXT);
  return y + 16 + bodyH;
}

function header(p: Painter, y: number, rateTitle: string): number {
  for (const c of COLUMNS) {
    const { x, w } = inner(c);
    const title = c.key === 'rate' ? rateTitle : c.title;
    p.text(title, x, y, w, HEAD_H, LABEL, { bold: true, align: c.align });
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
    p.text(value, x, y + 2, w, 15, TEXT, { align: c.align });
  };
  at('item', line.ref);
  at('qty', line.boxes.toLocaleString('en-US'));
  at('unit', isProduceLine(line) ? line.size : 'box');
  const desc = inner(COLUMNS[3]);
  p.paragraph(row.desc, desc.x, y + 5, TEXT);
  at('rate', plain(line.pricePerBox));
  at('amount', plain(lineTotal(line)));
}

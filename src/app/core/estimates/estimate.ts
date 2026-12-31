import type { Timestamp } from 'firebase/firestore';
import { type Produce, produceName } from '../produce/produce';
import { type Product, type WeightUnit, isWeightUnit, productKey } from '../products/product';

/** Life of a proforma, as in the desktop app (Borrador, Enviado, Aceptado, Rechazado). */
export const ESTIMATE_STATUSES = ['draft', 'sent', 'accepted', 'rejected'] as const;
export type EstimateStatus = (typeof ESTIMATE_STATUSES)[number];

/**
 * Where a line comes from: a Nezka product (sold by the box, with photo and UPC) or a fresh
 * item from Produce (sold by its own unit: 24 ct, 50 lbs…, no photo).
 */
export type LineKind = 'product' | 'produce';

/**
 * One product on an estimate. The product's data is copied, so the proforma keeps what was
 * quoted even if the catalog changes later. A produce line keeps its code in `ref`, its name in
 * `description`, its unit in `size`, the quantity in `boxes` and the price per unit in
 * `pricePerBox`, so totals work the same for both kinds.
 */
export interface EstimateLine {
  readonly kind: LineKind;
  readonly productId: string;
  /** The produce item, on produce lines; empty on Nezka lines. */
  readonly produceId: string;
  readonly ref: string;
  readonly description: string;
  readonly upc: string;
  readonly size: string;
  readonly pack: string;
  readonly boxes: number;
  readonly pricePerBox: number;
  /** The product's price per unit when the line was added; 0 when it has none. */
  readonly pricePerUnit: number;
  /** Produce lines: the price on the Prices page when added (0 if it had none). */
  readonly listPrice: number;
  /** The product's box weight when the line was added (0 when it had none). */
  readonly boxWeight?: number;
  readonly boxWeightUnit?: WeightUnit;
}

export function isProduceLine(line: Pick<EstimateLine, 'kind'>): boolean {
  return line.kind === 'produce';
}

/** What a person edits on an estimate. */
export interface EstimateData {
  readonly number: string;
  readonly clientId: string;
  /** ISO date, `yyyy-mm-dd`. */
  readonly date: string;
  readonly reference: string;
  readonly status: EstimateStatus;
  readonly notes: string;
  readonly lines: readonly EstimateLine[];
}

/** What the PDF draws: an invoice passes as one (client, number, date, lines and totals). */
export interface Estimate extends EstimateData {
  readonly id: string;
  /** Copied from the client when saving, so lists and PDFs need no extra reads. */
  readonly clientName: string;
  readonly clientBranch: string;
  readonly totalBoxes: number;
  readonly total: number;
  readonly createdAt?: Timestamp;
  readonly updatedAt?: Timestamp;
}

export const MAX_LINES = 300;
export const MAX_BOXES = 1_000_000;

/** Today in the person's time zone, as `yyyy-mm-dd`. */
export function todayIso(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function isIsoDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const [y, m, d] = text.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** "28/10/2026" in Spanish, "10/28/2026" in English. */
export function displayDate(iso: string, lang: 'es' | 'en'): string {
  if (!isIsoDate(iso)) return iso;
  const [y, m, d] = iso.split('-');
  return lang === 'es' ? `${d}/${m}/${y}` : `${m}/${d}/${y}`;
}

/** "October 28, 2026": the proforma is printed in English, like the desktop app's. */
export function longDate(iso: string): string {
  if (!isIsoDate(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function lineTotal(line: Pick<EstimateLine, 'boxes' | 'pricePerBox'>): number {
  return Math.round(line.boxes * line.pricePerBox * 100) / 100;
}

type TotalsLine = Pick<EstimateLine, 'boxes' | 'pricePerBox'> & Partial<Pick<EstimateLine, 'kind'>>;

function sumOf(lines: readonly TotalsLine[]) {
  return {
    count: lines.length,
    quantity: lines.reduce((sum, l) => sum + l.boxes, 0),
    total: Math.round(lines.reduce((sum, l) => sum + lineTotal(l), 0) * 100) / 100,
  };
}

/**
 * `boxes` counts every quantity (it is what gets stored); `nezka` and `produce` split the
 * lines by kind, for the screen and the PDF.
 */
export function totals(lines: readonly TotalsLine[]) {
  const all = sumOf(lines);
  return {
    items: all.count,
    boxes: all.quantity,
    total: all.total,
    nezka: sumOf(lines.filter((l) => l.kind !== 'produce')),
    produce: sumOf(lines.filter((l) => l.kind === 'produce')),
  };
}

export function lineFromProduct(p: Product, boxes = 1): EstimateLine {
  return {
    kind: 'product',
    produceId: '',
    listPrice: 0,
    productId: p.id,
    ref: p.ref,
    description: p.description,
    upc: p.upc,
    size: p.size,
    pack: p.pack,
    boxes,
    pricePerBox: p.pricePerBox,
    pricePerUnit: p.pricePerUnit,
    boxWeight: p.boxWeight,
    boxWeightUnit: p.boxWeightUnit,
  };
}

/** A fresh item at its list price (0 when it has none: the person types it). */
export function lineFromProduce(p: Produce, quantity = 1): EstimateLine {
  return {
    kind: 'produce',
    productId: '',
    produceId: p.id,
    ref: p.code,
    description: produceName(p),
    upc: '',
    size: p.unit,
    pack: '',
    boxes: quantity,
    pricePerBox: p.price ?? 0,
    pricePerUnit: 0,
    listPrice: p.price ?? 0,
  };
}

/** Nezka lines first, then produce, each in the order they were added: how they are shown. */
export function groupLines<T extends { readonly line: Pick<EstimateLine, 'kind'> }>(
  list: readonly T[],
): { item: T; index: number }[] {
  const indexed = list.map((item, index) => ({ item, index }));
  return [
    ...indexed.filter((x) => !isProduceLine(x.item.line)),
    ...indexed.filter((x) => isProduceLine(x.item.line)),
  ];
}

/**
 * Lines saved without their product (estimates imported before their products were on the web)
 * find it again by reference or UPC plus description, so they get its photo.
 */
export function linkLines(
  lines: readonly EstimateLine[],
  products: readonly Product[],
): EstimateLine[] {
  if (lines.every((l) => l.productId || isProduceLine(l))) return [...lines];
  const ids = new Map<string, string>();
  for (const p of products) for (const key of productKey(p)) if (!ids.has(key)) ids.set(key, p.id);
  return lines.map((l) =>
    l.productId || isProduceLine(l)
      ? l
      : {
          ...l,
          productId:
            productKey(l)
              .map((k) => ids.get(k))
              .find(Boolean) ?? '',
        },
  );
}

function text(data: Record<string, unknown>, key: string): string {
  const v = data[key];
  return typeof v === 'string' ? v : '';
}

function num(data: Record<string, unknown>, key: string): number {
  const v = Number(data[key]);
  return Number.isFinite(v) ? v : 0;
}

export function toLine(data: Record<string, unknown>): EstimateLine {
  return {
    kind: data['kind'] === 'produce' ? 'produce' : 'product',
    productId: text(data, 'productId'),
    produceId: text(data, 'produceId'),
    ref: text(data, 'ref'),
    description: text(data, 'description'),
    upc: text(data, 'upc'),
    size: text(data, 'size'),
    pack: text(data, 'pack'),
    boxes: num(data, 'boxes'),
    pricePerBox: num(data, 'pricePerBox'),
    pricePerUnit: num(data, 'pricePerUnit'),
    listPrice: num(data, 'listPrice'),
    boxWeight: Math.max(0, num(data, 'boxWeight')),
    boxWeightUnit: isWeightUnit(data['boxWeightUnit']) ? data['boxWeightUnit'] : 'lb',
  };
}

/** Boxes whole, prices in cents: how lines are stored. */
export function normalizeLines(lines: readonly EstimateLine[]): EstimateLine[] {
  return lines.map((l) => ({
    kind: l.kind,
    productId: l.productId,
    produceId: l.produceId,
    ref: l.ref,
    description: l.description,
    upc: l.upc,
    size: l.size,
    pack: l.pack,
    boxes: Math.round(l.boxes),
    pricePerBox: Math.round(l.pricePerBox * 100) / 100,
    pricePerUnit: Math.round((l.pricePerUnit || 0) * 100) / 100,
    listPrice: Math.round((l.listPrice || 0) * 100) / 100,
    boxWeight: l.boxWeight || 0,
    boxWeightUnit: l.boxWeightUnit ?? 'lb',
  }));
}

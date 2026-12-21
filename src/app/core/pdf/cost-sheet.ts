import type { jsPDF } from 'jspdf';
import { groupByCategory } from '../products/category';
import type { Product, WeightUnit } from '../products/product';
import type { ProductCosts } from '../products/product-costs.service';
import { type SizeUnit, convertSize, sizeText } from '../products/size';
import { type BrandImages, COMPANY_NAME, CONTENT_W, MARGIN, Painter } from './pdf-kit';

/**
 * "Costos y pesos": an internal sheet for administrators with the cost, the price and the
 * weights of each product, without photos. Black and white like the stock list, in the app's
 * language. The cost comes from `productCosts`, which only administrators can read.
 */

/** A weight as typed and the same weight in the other system: "6 oz" and "170.1 g". */
export interface WeightText {
  readonly main: string;
  readonly other: string;
}

const NO_WEIGHT: WeightText = { main: '', other: '' };

// The unit each one is shown next to: metric beside US units and the other way around.
const SIZE_PAIR: Record<SizeUnit, SizeUnit> = {
  g: 'oz',
  kg: 'lb',
  oz: 'g',
  lb: 'kg',
  ml: 'fl oz',
  L: 'fl oz',
  'fl oz': 'ml',
};
const BOX_PAIR: Record<WeightUnit, WeightUnit> = { lb: 'kg', oz: 'kg', kg: 'lb', g: 'lb' };

function paired(value: number, unit: SizeUnit, other: SizeUnit): WeightText {
  const converted = convertSize(value, unit, other);
  return {
    main: sizeText(value, unit),
    other: converted === null ? '' : sizeText(converted, other),
  };
}

/** What one unit weighs: the product's size, with its conversion when it is a number. */
export function itemWeight(p: Pick<Product, 'size' | 'sizeValue' | 'sizeUnit'>): WeightText {
  if (p.sizeValue > 0 && p.sizeUnit && p.sizeUnit !== 'text') {
    return paired(p.sizeValue, p.sizeUnit, SIZE_PAIR[p.sizeUnit]);
  }
  return p.size.trim() ? { main: p.size.trim(), other: '' } : NO_WEIGHT;
}

/** What a full box weighs with its carton (gross), in lb and kg. */
export function boxWeight(p: Pick<Product, 'boxWeight' | 'boxWeightUnit'>): WeightText {
  if (!(p.boxWeight > 0)) return NO_WEIGHT;
  return paired(p.boxWeight, p.boxWeightUnit, BOX_PAIR[p.boxWeightUnit]);
}

/** The words on the sheet, from the app's messages. */
export interface CostSheetText {
  readonly title: string;
  readonly internal: string;
  readonly columns: {
    readonly ref: string;
    readonly product: string;
    readonly pack: string;
    readonly itemWeight: readonly string[];
    readonly boxWeight: readonly string[];
    readonly cost: readonly string[];
    readonly price: readonly string[];
  };
  readonly note: string;
  readonly cont: string;
  readonly page: (page: number, pages: number) => string;
}

export interface CostSheetInput {
  /** The products as the screen lists them; the sheet groups them by category. */
  readonly products: readonly Product[];
  readonly costs: ProductCosts;
  /** Date and time printed on the sheet, already in the app's language. */
  readonly when: string;
  /** What the list was narrowed to and how many products, such as "Activos · 103 productos". */
  readonly scope: string;
  /** The printed name of a category ('' for products without one). */
  readonly categoryName: (category: string) => string;
  readonly text: CostSheetText;
}

const BLACK_INK = '#000000';
const GREY = '#555555';
const RULE = '#c8c8c8';
const HEAD_H = 22;
const GROUP_H = 16;
const ROW_H = 13;
const FOOT_Y = 760;
const BOTTOM = FOOT_Y - 22;
const DASH = '—';

// Columns: left edge of Ref. and Product, right edge of the others.
const REF_X = MARGIN + 2;
const PRODUCT_X = MARGIN + 30;
const PACK_R = MARGIN + 238;
const ITEM_R = MARGIN + 336;
const BOX_R = MARGIN + 434;
const COST_R = MARGIN + 486;
const PRICE_R = MARGIN + CONTENT_W - 2;
const PRODUCT_W = PACK_R - 34 - PRODUCT_X;

function money(value: number): string {
  return value > 0
    ? `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : DASH;
}

/** Ref., product, pack, both weights, cost and price per box, by category. Returns the page count. */
export function drawCostSheet(doc: jsPDF, input: CostSheetInput, brand: BrandImages): number {
  const p = new Painter(doc);
  let y = heading(p, input, brand);
  columnHeads(p, input.text, y);
  y += HEAD_H + 2;
  const pageTop = 30 + HEAD_H + 2;

  const groups = groupByCategory(input.products, input.categoryName);
  for (const group of groups) {
    let first = true;
    for (const product of group.items) {
      // A category title never stays alone at the bottom of a page.
      const need = (first ? GROUP_H + 6 : 0) + ROW_H;
      if (y + need > BOTTOM) {
        doc.addPage();
        columnHeads(p, input.text, 30);
        y = pageTop;
        groupTitle(p, group.title + (first ? '' : ` ${input.text.cont}`), y);
        y += GROUP_H;
      } else if (first) {
        y += 6;
        groupTitle(p, group.title, y);
        y += GROUP_H;
      }
      first = false;
      drawRow(p, product, input.costs.get(product.id) ?? 0, y);
      y += ROW_H;
    }
  }
  if (y + 18 <= BOTTOM + 14) {
    p.text(input.text.note, MARGIN, y + 6, CONTENT_W, 12, 7, { color: GREY });
  }

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    footer(p, input, page, pages);
  }
  return pages;
}

/** Grey logo on the left; title, date, what was printed and the INTERNAL mark on the right. */
function heading(p: Painter, input: CostSheetInput, brand: BrandImages): number {
  p.image(brand.logoGray ?? null, MARGIN, 28, 96, 40.5);
  const right = { align: 'right' as const };
  p.text(input.text.title, MARGIN, 26, CONTENT_W, 18, 15, { ...right, bold: true });
  p.text(input.when, MARGIN, 44, CONTENT_W, 12, 9, { ...right, color: GREY });
  p.text(input.scope, MARGIN, 56, CONTENT_W, 12, 8, { ...right, color: GREY });
  p.font(7.5, true, BLACK_INK);
  const w = p.doc.getTextWidth(input.text.internal) + 10;
  const x = MARGIN + CONTENT_W - w;
  p.box(x, 70, w, 12, BLACK_INK, 0.7);
  p.text(input.text.internal, x, 70, w, 12, 7.5, { bold: true, color: BLACK_INK, align: 'center' });
  p.hline(MARGIN, MARGIN + CONTENT_W, 90, BLACK_INK, 0.8);
  return 96;
}

function columnHeads(p: Painter, text: CostSheetText, y: number): void {
  const c = text.columns;
  const head = { color: GREY };
  const bottom = y + HEAD_H / 2;
  p.text(c.ref, REF_X, bottom, 26, HEAD_H / 2, 6.5, head);
  p.text(c.product, PRODUCT_X, bottom, PRODUCT_W, HEAD_H / 2, 6.5, head);
  p.text(c.pack, PACK_R - 40, bottom, 40, HEAD_H / 2, 6.5, { ...head, align: 'right' });
  const twoLines: [readonly string[], number, number][] = [
    [c.itemWeight, ITEM_R, 90],
    [c.boxWeight, BOX_R, 90],
    [c.cost, COST_R, 46],
    [c.price, PRICE_R, 46],
  ];
  for (const [[top = '', sub = ''], r, w] of twoLines) {
    p.text(top, r - w, y, w, HEAD_H / 2, 6.5, { ...head, align: 'right' });
    p.text(sub, r - w, bottom, w, HEAD_H / 2, 6.5, { ...head, align: 'right' });
  }
}

function groupTitle(p: Painter, title: string, y: number): void {
  p.text(title.toUpperCase(), REF_X, y, CONTENT_W - 4, GROUP_H, 7.5, {
    bold: true,
    color: BLACK_INK,
  });
  p.hline(MARGIN, MARGIN + CONTENT_W, y + GROUP_H, BLACK_INK, 0.8);
}

/** "6 oz (170.1 g)": the typed weight in black and its conversion in grey, right aligned. */
function weight(p: Painter, value: WeightText, right: number, y: number): void {
  if (!value.main) {
    p.text(DASH, right - 90, y, 90, ROW_H, 8, { color: BLACK_INK, align: 'right' });
    return;
  }
  let edge = right;
  if (value.other) {
    const other = `(${value.other})`;
    p.text(other, right - 90, y, 90, ROW_H, 7.5, { color: GREY, align: 'right' });
    p.font(7.5);
    edge -= p.doc.getTextWidth(other) + 3;
  }
  p.text(value.main, right - 90, y, edge - (right - 90), ROW_H, 8, {
    color: BLACK_INK,
    align: 'right',
  });
}

function drawRow(p: Painter, product: Product, cost: number, y: number): void {
  p.text(product.ref.trim() || DASH, REF_X, y, 26, ROW_H, 7.5, { color: GREY });
  p.text(product.description, PRODUCT_X, y, PRODUCT_W, ROW_H, 8, { color: BLACK_INK });
  p.text(product.pack.trim() || DASH, PACK_R - 40, y, 40, ROW_H, 8, {
    color: BLACK_INK,
    align: 'right',
  });
  weight(p, itemWeight(product), ITEM_R, y);
  weight(p, boxWeight(product), BOX_R, y);
  p.text(money(cost), COST_R - 46, y, 46, ROW_H, 8.5, {
    bold: cost > 0,
    color: BLACK_INK,
    align: 'right',
  });
  p.text(money(product.pricePerBox), PRICE_R - 46, y, 46, ROW_H, 8, {
    color: BLACK_INK,
    align: 'right',
  });
  p.hline(MARGIN, MARGIN + CONTENT_W, y + ROW_H, RULE, 0.4);
}

function footer(p: Painter, input: CostSheetInput, page: number, pages: number): void {
  p.hline(MARGIN, MARGIN + CONTENT_W, FOOT_Y, RULE, 0.5);
  const label = `${COMPANY_NAME} · ${input.text.title} · ${input.text.internal} · ${input.when}`;
  p.text(label, MARGIN, FOOT_Y + 3, CONTENT_W - 70, 12, 7, { color: GREY });
  p.text(input.text.page(page, pages), MARGIN, FOOT_Y + 3, CONTENT_W, 12, 7, {
    color: GREY,
    align: 'right',
  });
}

/** `Costos_y_pesos_2026-12-21.pdf` in Spanish, `Costs_and_weights_2026-12-21.pdf` in English. */
export function costSheetFileName(date: string, lang: 'es' | 'en'): string {
  return `${lang === 'es' ? 'Costos_y_pesos' : 'Costs_and_weights'}_${date}.pdf`;
}

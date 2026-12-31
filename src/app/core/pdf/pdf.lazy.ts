/** jsPDF and the document layouts, loaded the first time someone asks for a PDF. */
import { jsPDF } from 'jspdf';
import { COMPANY_NAME, type BrandImages } from './pdf-kit';
import { type CostSheetInput, drawCostSheet } from './cost-sheet';
import { CATALOG_TITLE, type CatalogInput, drawCatalog } from './catalog';
import { PRICE_LIST_TITLE, type PriceListInput, drawPriceList } from './price-list';
import { type ProformaInput, drawProforma } from './proforma';
import { drawSimpleProforma } from './proforma-simple';
import {
  COUNT_RESULT_TITLE,
  COUNT_SHEET_TITLE,
  type CountResultInput,
  type SheetItem,
  drawCountResult,
  drawCountSheet,
} from './count-sheet';
import { STOCK_LIST_TITLE, type StockListInput, drawStockList } from './stock-list';

function newDocument(title: string): jsPDF {
  const doc = new jsPDF({ unit: 'pt', format: 'letter', compress: true });
  doc.setProperties({ title, creator: COMPANY_NAME, author: COMPANY_NAME });
  return doc;
}

/**
 * One or more proformas in one PDF, each starting on a new page: in color with photos
 * (`full`) or in black and white without them (`simple`).
 */
export function proformasPdf(
  inputs: readonly ProformaInput[],
  brand: BrandImages,
  layout: 'full' | 'simple' = 'full',
): Blob {
  const first = inputs[0]?.estimate;
  const doc = newDocument(
    inputs.length === 1 && first
      ? `${inputs[0].invoice ? 'Invoice ' : ''}${first.number} – ${first.clientName}`
      : 'Invoices',
  );
  inputs.forEach((input, i) => {
    if (i) doc.addPage();
    if (layout === 'simple') drawSimpleProforma(doc, input, brand);
    else drawProforma(doc, input, brand);
  });
  return doc.output('blob');
}

/** The product catalog, without any client. */
export function catalogPdf(input: CatalogInput, brand: BrandImages): Blob {
  const doc = newDocument(CATALOG_TITLE);
  drawCatalog(doc, input, brand);
  return doc.output('blob');
}

/** The fresh produce price list. */
export function priceListPdf(input: PriceListInput, brand: BrandImages): Blob {
  const doc = newDocument(PRICE_LIST_TITLE);
  drawPriceList(doc, input, brand);
  return doc.output('blob');
}

/** What fresh produce is in stock, in cases. */
export function stockListPdf(input: StockListInput, brand: BrandImages): Blob {
  const doc = newDocument(STOCK_LIST_TITLE);
  drawStockList(doc, input, brand);
  return doc.output('blob');
}

/** A blank sheet to count the warehouse by hand. */
export function countSheetPdf(items: readonly SheetItem[], brand: BrandImages): Blob {
  const doc = newDocument(COUNT_SHEET_TITLE);
  drawCountSheet(doc, items, brand);
  return doc.output('blob');
}

/** What one physical count found. */
export function countResultPdf(input: CountResultInput, brand: BrandImages): Blob {
  const doc = newDocument(COUNT_RESULT_TITLE);
  drawCountResult(doc, input, brand);
  return doc.output('blob');
}

/** Internal sheet of costs, prices and weights, for administrators. */
export function costSheetPdf(input: CostSheetInput, brand: BrandImages): Blob {
  const doc = newDocument(input.text.title);
  drawCostSheet(doc, input, brand);
  return doc.output('blob');
}

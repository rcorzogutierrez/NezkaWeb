import { DOCUMENT, Service, inject } from '@angular/core';
import { ClientsService } from '../clients/clients.service';
import { type Estimate, linkLines } from '../estimates/estimate';
import type { Invoice } from '../invoices/invoice';
import type { Produce } from '../produce/produce';
import type { Product } from '../products/product';
import { ProductsService } from '../products/products.service';
import type { BrandImages, PdfImage } from './pdf-kit';
import type { CostSheetInput } from './cost-sheet';
import type { CountResultInput, SheetItem } from './count-sheet';
import type { StockListInput } from './stock-list';

/** Color with photos, or black and white without them (saves ink). */
export type PdfLayout = 'full' | 'simple';

/** Builds the PDFs in the browser: nothing is uploaded, the file is saved or opened locally. */
@Service()
export class PdfService {
  private readonly document = inject(DOCUMENT);
  private readonly clients = inject(ClientsService);
  private readonly products = inject(ProductsService);
  private brand: Promise<BrandImages> | null = null;

  /** An invoice: the client's address, its lines, and P.O., terms, due date and ship to. */
  invoice(invoice: Invoice, layout: PdfLayout = 'full'): Promise<Blob> {
    return this.invoices([invoice], layout);
  }

  /** Several invoices in one PDF, each starting on its own page, in the given order. */
  async invoices(list: readonly Invoice[], layout: PdfLayout = 'full'): Promise<Blob> {
    const asDocuments: Estimate[] = list.map((invoice) => ({
      id: invoice.id,
      number: invoice.number,
      clientId: invoice.clientId,
      clientName: invoice.clientName,
      clientBranch: invoice.clientBranch,
      date: invoice.date,
      reference: invoice.reference,
      status: 'accepted',
      notes: invoice.notes,
      lines: invoice.lines,
      totalBoxes: invoice.totalBoxes,
      total: invoice.total,
    }));
    const documents = await this.linked(asDocuments);
    const clientIds = [...new Set(documents.map((d) => d.clientId).filter(Boolean))];
    const [lazy, brand, clients, photos] = await Promise.all([
      import('./pdf.lazy'),
      this.brandImages(),
      // A client that could not be read fails the PDF, so an invoice never goes out without its
      // address; a deleted client (null) still prints with the saved name.
      Promise.all(clientIds.map((id) => this.clients.get(id))),
      layout === 'simple'
        ? new Map<string, PdfImage>()
        : this.photos(documents.flatMap((d) => d.lines.map((l) => l.productId).filter(Boolean))),
    ]);
    const byId = new Map(clientIds.map((id, i) => [id, clients[i] ?? null]));
    const inputs = documents.map((estimate, i) => ({
      estimate,
      client: byId.get(estimate.clientId) ?? null,
      photos,
      invoice: {
        poNumber: list[i].poNumber,
        terms: list[i].terms,
        dueDate: list[i].dueDate,
        shipTo: list[i].shipTo,
      },
    }));
    return lazy.proformasPdf(inputs, brand, layout);
  }

  /** The catalog of the given products, in that order, with or without prices. */
  async catalog(
    products: readonly Product[],
    showPrices: boolean,
    date: string,
    byCategory = false,
  ): Promise<Blob> {
    const [lazy, brand, photos] = await Promise.all([
      import('./pdf.lazy'),
      this.brandImages(),
      this.imagesOf(new Map(products.filter((p) => p.photoThumb).map((p) => [p.id, p.photoThumb]))),
    ]);
    return lazy.catalogPdf({ products, showPrices, date, photos, byCategory }, brand);
  }

  /** The fresh produce price list, in the given order. */
  async priceList(items: readonly Produce[], date: string, brands = false): Promise<Blob> {
    const [lazy, brand] = await Promise.all([import('./pdf.lazy'), this.brandImages()]);
    return lazy.priceListPdf({ items, date, brands }, brand);
  }

  /** The stock on hand of fresh produce, as the inventory screen shows it. */
  async stockList(input: StockListInput): Promise<Blob> {
    const [lazy, brand] = await Promise.all([import('./pdf.lazy'), this.brandImages()]);
    return lazy.stockListPdf(input, brand);
  }

  /** A blank sheet to count the warehouse by hand, without app quantities. */
  async countSheet(items: readonly SheetItem[]): Promise<Blob> {
    const [lazy, brand] = await Promise.all([import('./pdf.lazy'), this.brandImages()]);
    return lazy.countSheetPdf(items, brand);
  }

  /** What one physical count found. */
  async countResult(input: CountResultInput): Promise<Blob> {
    const [lazy, brand] = await Promise.all([import('./pdf.lazy'), this.brandImages()]);
    return lazy.countResultPdf(input, brand);
  }

  /** The internal sheet of costs, prices and weights (administrators only). */
  async costSheet(input: CostSheetInput): Promise<Blob> {
    const [lazy, brand] = await Promise.all([import('./pdf.lazy'), this.brandImages()]);
    return lazy.costSheetPdf(input, brand);
  }

  /** Saves the file with its name, as the browser's download. */
  download(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const a = this.document.createElement('a');
    a.href = url;
    a.download = fileName;
    this.document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  /** Shows the PDF in a new tab, where it can be printed. */
  open(blob: Blob, target: Window | null): void {
    const url = URL.createObjectURL(blob);
    if (target) target.location.href = url;
    else this.document.defaultView?.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
  }

  /** Lines that lost their product get it back, so the PDF shows the photos. */
  private async linked(estimates: readonly Estimate[]): Promise<readonly Estimate[]> {
    if (estimates.every((e) => e.lines.every((l) => l.productId))) return estimates;
    const products = await this.products.list().catch(() => []);
    return estimates.map((e) => ({ ...e, lines: linkLines(e.lines, products) }));
  }

  private async photos(ids: readonly string[]): Promise<Map<string, PdfImage>> {
    const thumbs = await this.products.thumbs(ids).catch(() => new Map<string, string>());
    return this.imagesOf(thumbs);
  }

  private async imagesOf(thumbs: ReadonlyMap<string, string>): Promise<Map<string, PdfImage>> {
    const images = new Map<string, PdfImage>();
    await Promise.all(
      [...thumbs].map(async ([id, data]) => {
        const img = await loadImage(this.document, data).catch(() => null);
        if (img) images.set(id, { data, width: img.naturalWidth, height: img.naturalHeight });
      }),
    );
    return images;
  }

  private brandImages(): Promise<BrandImages> {
    this.brand ??= Promise.all([
      this.asJpeg('brand/logo.webp'),
      this.asJpeg('brand/frutas.webp'),
      this.asJpeg('brand/logo.webp', true),
    ]).then(([logo, mascots, logoGray]) => ({ logo, mascots, logoGray }));
    return this.brand;
  }

  /** jsPDF takes JPEG and PNG; the brand pictures are WebP, so they go through a canvas. */
  private async asJpeg(path: string, gray = false): Promise<PdfImage | null> {
    try {
      const img = await loadImage(this.document, new URL(path, this.document.baseURI).href);
      const canvas = this.document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      if (gray) toGray(ctx, canvas.width, canvas.height);
      return {
        data: canvas.toDataURL('image/jpeg', 0.92),
        width: canvas.width,
        height: canvas.height,
      };
    } catch {
      return null;
    }
  }
}

/** Shades of grey (luma), for the black and white layout. */
function toGray(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const image = ctx.getImageData(0, 0, width, height);
  const px = image.data;
  for (let i = 0; i < px.length; i += 4) {
    const y = Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
    px[i] = px[i + 1] = px[i + 2] = y;
  }
  ctx.putImageData(image, 0, 0);
}

function loadImage(document: Document, src: string): Promise<HTMLImageElement> {
  const img = document.createElement('img');
  img.src = src;
  return img.decode().then(() => img);
}

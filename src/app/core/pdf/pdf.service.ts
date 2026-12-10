import { DOCUMENT, Service, inject } from '@angular/core';
import { ClientsService } from '../clients/clients.service';
import { type Estimate, linkLines } from '../estimates/estimate';
import type { Invoice } from '../invoices/invoice';
import type { Produce } from '../produce/produce';
import type { Product } from '../products/product';
import { ProductsService } from '../products/products.service';
import type { BrandImages, PdfImage } from './pdf-kit';

/** Color with photos, or black and white without them (saves ink). */
export type PdfLayout = 'full' | 'simple';

/** Builds the PDFs in the browser: nothing is uploaded, the file is saved or opened locally. */
@Service()
export class PdfService {
  private readonly document = inject(DOCUMENT);
  private readonly clients = inject(ClientsService);
  private readonly products = inject(ProductsService);
  private brand: Promise<BrandImages> | null = null;

  /** The proforma of an estimate, with the client's address and (in color) the photos. */
  proforma(estimate: Estimate, layout: PdfLayout = 'full'): Promise<Blob> {
    return this.proformas([estimate], layout);
  }

  /** Several proformas in one PDF, each starting on its own page, in the given order. */
  async proformas(list: readonly Estimate[], layout: PdfLayout = 'full'): Promise<Blob> {
    const estimates = await this.linked(list);
    const clientIds = [...new Set(estimates.map((e) => e.clientId).filter(Boolean))];
    const [lazy, brand, clients, photos] = await Promise.all([
      import('./pdf.lazy'),
      this.brandImages(),
      Promise.all(clientIds.map((id) => this.clients.get(id).catch(() => null))),
      layout === 'simple'
        ? new Map<string, PdfImage>()
        : this.photos(estimates.flatMap((e) => e.lines.map((l) => l.productId).filter(Boolean))),
    ]);
    const byId = new Map(clientIds.map((id, i) => [id, clients[i] ?? null]));
    const inputs = estimates.map((estimate) => ({
      estimate,
      client: byId.get(estimate.clientId) ?? null,
      photos,
    }));
    return lazy.proformasPdf(inputs, brand, layout);
  }

  /** An invoice, drawn like its estimate's proforma plus P.O., terms, due date and ship to. */
  async invoice(invoice: Invoice, layout: PdfLayout = 'full'): Promise<Blob> {
    const asEstimate: Estimate = {
      id: invoice.estimateId,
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
    };
    const [estimate] = await this.linked([asEstimate]);
    const [lazy, brand, client, photos] = await Promise.all([
      import('./pdf.lazy'),
      this.brandImages(),
      estimate.clientId ? this.clients.get(estimate.clientId).catch(() => null) : null,
      layout === 'simple'
        ? new Map<string, PdfImage>()
        : this.photos(estimate.lines.map((l) => l.productId).filter(Boolean)),
    ]);
    const extras = {
      poNumber: invoice.poNumber,
      terms: invoice.terms,
      dueDate: invoice.dueDate,
      shipTo: invoice.shipTo,
      estimateNumber: invoice.estimateNumber,
    };
    return lazy.proformasPdf([{ estimate, client, photos, invoice: extras }], brand, layout);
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
  async priceList(items: readonly Produce[], date: string): Promise<Blob> {
    const [lazy, brand] = await Promise.all([import('./pdf.lazy'), this.brandImages()]);
    return lazy.priceListPdf({ items, date }, brand);
  }

  /** The price list as one compact picture for WhatsApp (PNG). */
  async priceListImage(items: readonly Produce[], date: string): Promise<Blob> {
    const [lazy, logo] = await Promise.all([
      import('./price-list-image'),
      loadImage(this.document, new URL('brand/logo.webp', this.document.baseURI).href).catch(
        () => null,
      ),
    ]);
    return lazy.drawPriceListImage(this.document, {
      items,
      date,
      logo,
      logoSize: logo ? { width: logo.naturalWidth, height: logo.naturalHeight } : undefined,
    });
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

  /** Estimates whose lines lost their product get it back, so the PDF shows the photos. */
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

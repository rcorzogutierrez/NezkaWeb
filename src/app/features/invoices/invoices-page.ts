import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LucideFileDown, LucideLoaderCircle, LucideReceipt, LucideSearch } from '@lucide/angular';
import { displayDate } from '../../core/estimates/estimate';
import { I18nService } from '../../core/i18n/i18n.service';
import { type Invoice, invoiceFileName, matchesInvoiceSearch } from '../../core/invoices/invoice';
import { InvoicesService } from '../../core/invoices/invoices.service';
import { PdfService } from '../../core/pdf/pdf.service';
import { formatMoney } from '../../core/products/product';
import { FormAlert } from '../../shared/ui/form-alert';

/** `/invoices`: every invoice, newest first, with search and its PDF. */
@Component({
  selector: 'app-invoices-page',
  imports: [RouterLink, LucideFileDown, LucideLoaderCircle, LucideReceipt, LucideSearch, FormAlert],
  templateUrl: './invoices-page.html',
})
export class InvoicesPage {
  private readonly pdf = inject(PdfService);
  private readonly i18n = inject(I18nService);
  protected readonly t = this.i18n.t;
  private readonly live = inject(InvoicesService).watchAll();

  protected readonly search = signal('');
  protected readonly invoices = this.live.invoices;
  protected readonly loadFailed = this.live.error;
  protected readonly shown = computed(() =>
    (this.invoices() ?? []).filter((i) => matchesInvoiceSearch(i, this.search())),
  );
  protected readonly money = formatMoney;

  protected date(iso: string): string {
    return displayDate(iso, this.i18n.language());
  }

  protected readonly busyId = signal<string | null>(null);
  protected readonly pdfFailed = signal(false);

  protected async download(invoice: Invoice): Promise<void> {
    if (this.busyId()) return;
    this.busyId.set(invoice.id);
    this.pdfFailed.set(false);
    try {
      this.pdf.download(await this.pdf.invoice(invoice, 'simple'), invoiceFileName(invoice));
    } catch {
      this.pdfFailed.set(true);
    } finally {
      this.busyId.set(null);
    }
  }
}

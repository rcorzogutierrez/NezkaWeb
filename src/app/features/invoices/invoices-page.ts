import { Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { LucideFileDown, LucideLoaderCircle, LucideReceipt, LucideSearch } from '@lucide/angular';
import { displayDate } from '../../core/estimates/estimate';
import { I18nService } from '../../core/i18n/i18n.service';
import { type Invoice, invoiceFileName, matchesInvoiceSearch } from '../../core/invoices/invoice';
import { InvoicesService } from '../../core/invoices/invoices.service';
import { PdfService } from '../../core/pdf/pdf.service';
import { formatMoney } from '../../core/products/product';
import { FormAlert } from '../../shared/ui/form-alert';
import {
  DEFAULT_PAGE_SIZE,
  Paginator,
  pageOf,
  pageSizeOf,
  pageSlice,
} from '../../shared/ui/paginator';

/** `/invoices`: every invoice, newest first, with search and its PDF. */
@Component({
  selector: 'app-invoices-page',
  imports: [
    RouterLink,
    LucideFileDown,
    LucideLoaderCircle,
    LucideReceipt,
    LucideSearch,
    FormAlert,
    Paginator,
  ],
  templateUrl: './invoices-page.html',
})
export class InvoicesPage {
  private readonly pdf = inject(PdfService);
  private readonly i18n = inject(I18nService);
  protected readonly t = this.i18n.t;
  private readonly router = inject(Router);
  private readonly live = inject(InvoicesService).watchAll();

  /** `?page=` and `?size=` from the URL. */
  readonly page = input<string>();
  readonly size = input<string>();

  protected readonly search = signal('');
  protected readonly invoices = this.live.invoices;
  protected readonly loadFailed = this.live.error;
  protected readonly shown = computed(() =>
    (this.invoices() ?? []).filter((i) => matchesInvoiceSearch(i, this.search())),
  );
  protected readonly money = formatMoney;

  protected readonly pageNumber = linkedSignal(() => pageOf(this.page()));
  protected readonly pageSize = linkedSignal(() => pageSizeOf(this.size()));
  protected readonly pageRows = computed(() =>
    pageSlice(this.shown(), this.pageNumber(), this.pageSize()),
  );

  protected setSearch(value: string): void {
    this.search.set(value);
    this.setPage(1);
  }

  protected setPage(page: number): void {
    this.pageNumber.set(page);
    this.syncUrl();
  }

  protected setPageSize(size: number): void {
    this.pageSize.set(size);
    this.syncUrl();
  }

  private syncUrl(): void {
    void this.router.navigate([], {
      queryParams: {
        page: this.pageNumber() > 1 ? this.pageNumber() : null,
        size: this.pageSize() === DEFAULT_PAGE_SIZE ? null : this.pageSize(),
      },
      replaceUrl: true,
    });
  }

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

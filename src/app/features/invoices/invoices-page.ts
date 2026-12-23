import { Component, DOCUMENT, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  LucideExternalLink,
  LucideFileDown,
  LucideLoaderCircle,
  LucidePlus,
  LucideReceipt,
  LucideSearch,
  LucideX,
} from '@lucide/angular';
import { displayDate, todayIso } from '../../core/estimates/estimate';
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
import { EmptyState } from '../../shared/ui/empty-state';
import { ListSkeleton } from '../../shared/ui/list-skeleton';

/** `/invoices`: every invoice, newest first, with search, its PDF and several in one PDF. */
@Component({
  selector: 'app-invoices-page',
  imports: [
    ListSkeleton,
    EmptyState,
    RouterLink,
    LucideExternalLink,
    LucideFileDown,
    LucideLoaderCircle,
    LucidePlus,
    LucideReceipt,
    LucideSearch,
    LucideX,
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
  private readonly window = inject(DOCUMENT).defaultView;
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

  // Marked invoices, printed or saved together in one PDF.
  private readonly marked = signal<ReadonlySet<string>>(new Set());
  /** Marked and still listed, in the list's order: what goes into the PDF. */
  protected readonly markedShown = computed(() => {
    const marked = this.marked();
    return this.shown().filter((i) => marked.has(i.id));
  });
  protected readonly allMarked = computed(
    () => this.shown().length > 0 && this.markedShown().length === this.shown().length,
  );

  protected isMarked(id: string): boolean {
    return this.marked().has(id);
  }

  protected toggleMark(id: string, on: boolean): void {
    this.marked.update((set) => {
      const next = new Set(set);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  protected markAll(on: boolean): void {
    this.marked.set(on ? new Set(this.shown().map((i) => i.id)) : new Set());
  }

  protected async markedPdf(action: 'download' | 'open'): Promise<void> {
    const list = this.markedShown();
    if (!list.length || this.busyId()) return;
    // Opened before the wait, or the browser treats the new tab as a pop-up.
    const tab = action === 'open' ? (this.window?.open('', '_blank') ?? null) : null;
    this.busyId.set('marked');
    this.pdfFailed.set(false);
    try {
      const blob = await this.pdf.invoices(list, 'simple');
      if (action === 'open') this.pdf.open(blob, tab);
      else
        this.pdf.download(
          blob,
          list.length === 1 ? invoiceFileName(list[0]) : `Invoices_${todayIso()}.pdf`,
        );
    } catch {
      tab?.close();
      this.pdfFailed.set(true);
    } finally {
      this.busyId.set(null);
    }
  }
}

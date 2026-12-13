import {
  Component,
  DOCUMENT,
  type ElementRef,
  computed,
  inject,
  input,
  linkedSignal,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { FormField, FormRoot, form, maxLength, required, validate } from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';
import {
  LucideArrowLeft,
  LucideExternalLink,
  LucideFileDown,
  LucideLoaderCircle,
  LucidePackage,
  LucideReceipt,
  LucideTrash2,
} from '@lucide/angular';
import { SaveShortcut, SaveShortcutDirective } from '../../shared/ui/save-shortcut';
import { type ErrorKey, errorKey } from '../../core/auth/auth-errors';
import { AuthService } from '../../core/auth/auth.service';
import {
  displayDate,
  isIsoDate,
  isProduceLine,
  lineTotal,
  linkLines,
} from '../../core/estimates/estimate';
import { withCatalogWeights } from '../../core/estimates/weight';
import { ProductsService } from '../../core/products/products.service';
import { WeightSummary } from '../../shared/ui/weight-summary';
import { I18nService } from '../../core/i18n/i18n.service';
import {
  INVOICE_MAX_LENGTH,
  INVOICE_STATUSES,
  type Invoice,
  type InvoiceData,
  dueFromTerms,
  invoiceFileName,
  normalizeInvoice,
} from '../../core/invoices/invoice';
import { InvoicesService } from '../../core/invoices/invoices.service';
import { type PdfLayout, PdfService } from '../../core/pdf/pdf.service';
import { formatMoney } from '../../core/products/product';
import { UnsavedChanges } from '../../core/session/unsaved-changes.service';
import { FormAlert } from '../../shared/ui/form-alert';
import { NoticeService } from '../../shared/ui/notice.service';
import { TextField } from '../../shared/ui/text-field';

type Model = { -readonly [K in keyof InvoiceData]: InvoiceData[K] };

function toModel(i: Invoice | null | undefined): Model {
  return {
    date: i?.date ?? '',
    poNumber: i?.poNumber ?? '',
    terms: i?.terms ?? '',
    dueDate: i?.dueDate ?? '',
    shipTo: i?.shipTo ?? '',
    status: i?.status ?? 'open',
    notes: i?.notes ?? '',
  };
}

/** `/invoices/:id`: an invoice's header (P.O., terms, due date, ship to) and its PDF. */
@Component({
  selector: 'app-invoice-form',
  imports: [
    FormField,
    FormRoot,
    RouterLink,
    LucideArrowLeft,
    LucideExternalLink,
    LucideFileDown,
    LucideLoaderCircle,
    LucideTrash2,
    FormAlert,
    TextField,
    WeightSummary,
    LucideReceipt,
    LucidePackage,
    SaveShortcut,
    SaveShortcutDirective,
  ],
  templateUrl: './invoice-form.html',
})
export class InvoiceForm {
  private readonly invoices = inject(InvoicesService);
  private readonly pdf = inject(PdfService);
  private readonly notices = inject(NoticeService);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly i18n = inject(I18nService);
  protected readonly t = this.i18n.t;
  protected readonly isAdmin = inject(AuthService).isAdmin;
  protected readonly statuses = INVOICE_STATUSES;

  readonly id = input.required<string>();

  private readonly existing = resource({
    params: () => this.id(),
    loader: ({ params }) => this.invoices.get(params),
  });
  protected readonly invoice = computed(() => this.existing.value() ?? null);
  protected readonly loading = computed(() => this.existing.isLoading());
  protected readonly notFound = computed(
    () => !this.existing.isLoading() && this.existing.value() === null,
  );
  protected readonly loadError = computed(() =>
    this.existing.error() ? errorKey(this.existing.error()) : null,
  );

  private readonly model = linkedSignal<Model>(() => toModel(this.existing.value()));
  private readonly saved = linkedSignal<Model>(() => toModel(this.existing.value()));
  protected readonly dirty = computed(
    () =>
      JSON.stringify(normalizeInvoice(this.model())) !==
      JSON.stringify(normalizeInvoice(this.saved())),
  );

  /** Box weights come from the catalog for lines saved before the product had one. */
  private readonly liveProducts = inject(ProductsService).watchAll();
  protected readonly weightLines = computed(() => {
    const products = this.liveProducts.products() ?? [];
    const lines = linkLines(this.invoice()?.lines ?? [], products);
    return withCatalogWeights(lines, new Map(products.map((p) => [p.id, p])));
  });

  protected readonly money = formatMoney;
  protected readonly lineTotal = lineTotal;
  protected readonly isProduceLine = isProduceLine;
  protected date(iso: string): string {
    return displayDate(iso, this.i18n.language());
  }

  /** "Net 15" moves the due date along with the date or the terms. */
  protected syncDue(): void {
    const { date, terms } = this.model();
    const due = dueFromTerms(date, terms);
    if (due) this.model.update((m) => ({ ...m, dueDate: due }));
  }

  protected readonly error = signal<ErrorKey | null>(null);

  protected readonly invoiceForm = form(
    this.model,
    (path) => {
      validate(path.date, ({ value }) => (isIsoDate(value()) ? null : { kind: 'date' }));
      validate(path.dueDate, ({ value }) => (isIsoDate(value()) ? null : { kind: 'date' }));
      required(path.terms);
      maxLength(path.terms, INVOICE_MAX_LENGTH.terms);
      maxLength(path.poNumber, INVOICE_MAX_LENGTH.poNumber);
      maxLength(path.shipTo, INVOICE_MAX_LENGTH.shipTo);
      maxLength(path.notes, INVOICE_MAX_LENGTH.notes);
    },
    {
      submission: {
        action: async (f) => {
          this.error.set(null);
          const data = f().value();
          try {
            await this.invoices.update(this.id(), data);
          } catch (e) {
            this.error.set(errorKey(e));
            return;
          }
          this.saved.set({ ...data });
          this.invoiceForm().reset();
          const number = this.id();
          this.notices.show({ tone: 'success', text: () => this.t().invoices.updated(number) });
        },
      },
    },
  );

  constructor() {
    inject(UnsavedChanges).watch(() => this.dirty());
  }

  // PDF, in the layout last used for this client on this device (shared with estimates).
  private readonly storage = this.document.defaultView?.localStorage ?? null;
  protected readonly layout = linkedSignal<PdfLayout>(() => {
    const clientId = this.invoice()?.clientId;
    return this.readLayout(clientId) === 'full' ? 'full' : 'simple';
  });

  private readLayout(clientId: string | undefined): string | null {
    try {
      return clientId ? (this.storage?.getItem('nezka.pdfLayout.' + clientId) ?? null) : null;
    } catch {
      return null;
    }
  }

  protected setLayout(layout: PdfLayout): void {
    this.layout.set(layout);
    const clientId = this.invoice()?.clientId;
    try {
      if (clientId) this.storage?.setItem('nezka.pdfLayout.' + clientId, layout);
    } catch {
      // Not remembered in private mode; the PDF still uses it.
    }
  }

  protected readonly pdfBusy = signal(false);
  protected readonly pdfFailed = signal(false);

  protected async makePdf(open: boolean): Promise<void> {
    const current = this.invoice();
    if (!current || this.dirty() || this.pdfBusy()) return;
    const tab = open ? this.document.defaultView?.open('', '_blank') : null;
    this.pdfBusy.set(true);
    this.pdfFailed.set(false);
    try {
      const invoice = { ...current, ...this.saved() };
      const blob = await this.pdf.invoice(invoice, this.layout());
      if (open) this.pdf.open(blob, tab ?? null);
      else this.pdf.download(blob, invoiceFileName(invoice));
    } catch {
      tab?.close();
      this.pdfFailed.set(true);
    } finally {
      this.pdfBusy.set(false);
    }
  }

  // Deleting (administrators only).
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('deleteDialog');
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal<ErrorKey | null>(null);

  protected askDelete(): void {
    this.deleteError.set(null);
    this.dialog()?.nativeElement.showModal();
  }

  protected closeDelete(): void {
    this.dialog()?.nativeElement.close();
  }

  protected async confirmDelete(): Promise<void> {
    this.deleting.set(true);
    this.deleteError.set(null);
    try {
      await this.invoices.remove(this.id());
    } catch (e) {
      this.deleteError.set(errorKey(e));
      return;
    } finally {
      this.deleting.set(false);
    }
    this.closeDelete();
    this.saved.set(this.model());
    const number = this.id();
    this.notices.show({ tone: 'success', text: () => this.t().invoices.deleted(number) });
    await this.router.navigateByUrl('/invoices');
  }
}

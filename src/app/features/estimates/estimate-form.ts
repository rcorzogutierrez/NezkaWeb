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
import { NgOptimizedImage } from '@angular/common';
import { FormField, FormRoot, form, maxLength, required, validate } from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';
import {
  LucideArrowLeft,
  LucideCheck,
  LucideExternalLink,
  LucideFileDown,
  LucideFileText,
  LucideImageOff,
  LucideLoaderCircle,
  LucidePackage,
  LucidePlus,
  LucideReceipt,
  LucideSearch,
  LucideTrash2,
} from '@lucide/angular';
import { SaveShortcut, SaveShortcutDirective } from '../../shared/ui/save-shortcut';
import { type ErrorKey, errorKey } from '../../core/auth/auth-errors';
import { AuthService } from '../../core/auth/auth.service';
import { ClientsService } from '../../core/clients/clients.service';
import {
  ESTIMATE_MAX_LENGTH,
  ESTIMATE_STATUSES,
  type Estimate,
  type EstimateData,
  EstimateNumberTakenError,
  type EstimateLine,
  type EstimateStatus,
  MAX_BOXES,
  MAX_LINES,
  groupLines,
  isIsoDate,
  isProduceLine,
  isValidNumber,
  lineFromProduce,
  lineFromProduct,
  lineTotal,
  linkLines,
  normalizeEstimate,
  proformaFileName,
  todayIso,
  totals,
} from '../../core/estimates/estimate';
import { EstimatesService } from '../../core/estimates/estimates.service';
import { InvoicesService } from '../../core/invoices/invoices.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { UnsavedChanges } from '../../core/session/unsaved-changes.service';
import { type PdfLayout, PdfService } from '../../core/pdf/pdf.service';
import { type Produce, matchesProduceSearch } from '../../core/produce/produce';
import { ProduceService } from '../../core/produce/produce.service';
import {
  type Product,
  formatMoney,
  matchesProductSearch,
  parsePrice,
  priceText,
  unitPrice,
} from '../../core/products/product';
import { ProductsService } from '../../core/products/products.service';
import { withCatalogWeights } from '../../core/estimates/weight';
import { WeightSummary } from '../../shared/ui/weight-summary';
import { FormAlert } from '../../shared/ui/form-alert';
import { NoticeService } from '../../shared/ui/notice.service';
import { TextField } from '../../shared/ui/text-field';

/** The estimate's own fields, as the form edits them. */
interface HeaderModel {
  clientId: string;
  number: string;
  date: string;
  reference: string;
  status: EstimateStatus;
  notes: string;
}

/** A line with the boxes and price as typed, so a half-typed value is not lost. */
interface LineDraft {
  readonly line: EstimateLine;
  readonly boxes: string;
  readonly price: string;
}

function toHeader(e: Estimate | null | undefined, suggested = ''): HeaderModel {
  return {
    clientId: e?.clientId ?? '',
    number: e?.number ?? suggested,
    date: e?.date ?? todayIso(),
    reference: e?.reference ?? '',
    status: e?.status ?? 'draft',
    notes: e?.notes ?? '',
  };
}

function toDraft(line: EstimateLine): LineDraft {
  // A produce item without a list price starts empty, so the person types it.
  const empty = isProduceLine(line) ? '' : '0.00';
  return { line, boxes: String(line.boxes), price: priceText(line.pricePerBox) || empty };
}

/** Where the picker looks: the Nezka catalog or the Produce prices. */
export type PickSource = 'product' | 'produce';

/** Stable identity of a line in the table. */
function lineKey(line: EstimateLine): string {
  return isProduceLine(line)
    ? `produce:${line.produceId || line.description}`
    : `product:${line.productId || line.ref + line.description}`;
}

const LAYOUT_KEY = 'nezka.pdfLayout.';

function parseBoxes(text: string): number | null {
  const clean = text.trim().replace(/,/g, '');
  if (!/^\d+$/.test(clean)) return null;
  const n = Number(clean);
  return n >= 1 && n < MAX_BOXES ? n : null;
}

/** The line with the typed values, or null where they are not valid. */
function parsed(d: LineDraft): { boxes: number | null; price: number | null } {
  return { boxes: parseBoxes(d.boxes), price: parsePrice(d.price) };
}

const MAX_OPTIONS = 40;

/** Create (`/estimates/new`) or edit (`/estimates/:id`) a proforma and download its PDF. */
@Component({
  selector: 'app-estimate-form',
  imports: [
    WeightSummary,
    FormField,
    FormRoot,
    NgOptimizedImage,
    RouterLink,
    LucideArrowLeft,
    LucideCheck,
    LucideExternalLink,
    LucideFileDown,
    LucideImageOff,
    LucideLoaderCircle,
    LucidePlus,
    LucideReceipt,
    LucideSearch,
    LucideTrash2,
    FormAlert,
    TextField,
    LucideFileText,
    LucidePackage,
    SaveShortcut,
    SaveShortcutDirective,
  ],
  templateUrl: './estimate-form.html',
})
export class EstimateForm {
  private readonly estimates = inject(EstimatesService);
  private readonly notices = inject(NoticeService);
  private readonly pdf = inject(PdfService);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  protected readonly t = inject(I18nService).t;
  protected readonly isAdmin = inject(AuthService).isAdmin;

  /** Route parameter; absent on `/estimates/new`. */
  readonly id = input<string>();

  private readonly existing = resource({
    params: () => this.id(),
    loader: ({ params }) => this.estimates.get(params),
  });
  /** The next number of the series, for a new estimate. */
  private readonly suggested = resource({
    params: () => (this.id() ? undefined : Number(todayIso().slice(0, 4))),
    loader: ({ params }) => this.estimates.nextNumber(params),
  });

  protected readonly editing = computed(() => !!this.id());
  protected readonly loading = computed(() => this.editing() && this.existing.isLoading());
  protected readonly notFound = computed(
    () => this.editing() && !this.existing.isLoading() && this.existing.value() === null,
  );
  protected readonly loadError = computed(() =>
    this.existing.error() ? errorKey(this.existing.error()) : null,
  );
  protected readonly savedNumber = computed(() => this.existing.value()?.number ?? '');

  private readonly header = linkedSignal<
    { estimate: Estimate | null | undefined; suggested: string | undefined },
    HeaderModel
  >({
    source: () => ({ estimate: this.existing.value(), suggested: this.suggested.value() }),
    computation: (src, prev) => {
      // The suggested number arrives after the form is shown: keep what was typed meanwhile.
      if (prev && !src.estimate && prev.source.estimate === src.estimate) {
        return { ...prev.value, number: prev.value.number || (src.suggested ?? '') };
      }
      return toHeader(src.estimate, src.suggested);
    },
  });

  protected readonly lines = linkedSignal<LineDraft[]>(() =>
    (this.existing.value()?.lines ?? []).map(toDraft),
  );

  // Catalog and clients, live.
  private readonly liveClients = inject(ClientsService).watchAll();
  private readonly liveProducts = inject(ProductsService).watchAll();
  private readonly liveProduce = inject(ProduceService).watchAll();
  protected readonly statuses = ESTIMATE_STATUSES;

  /** Active clients, plus the estimate's own client even if it was deactivated. */
  protected readonly clientOptions = computed(() => {
    const current = this.header().clientId;
    return (this.liveClients.clients() ?? []).filter((c) => c.active || c.id === current);
  });
  protected readonly clientsLoaded = computed(() => this.liveClients.clients() !== undefined);

  private readonly productsById = computed(
    () => new Map((this.liveProducts.products() ?? []).map((p) => [p.id, p])),
  );

  /** The line's product; lines saved without one find it by ref or UPC plus description. */
  private productIdOf(line: EstimateLine): string {
    if (line.productId || isProduceLine(line)) return line.productId;
    return linkLines([line], this.liveProducts.products() ?? [])[0].productId;
  }

  protected photoOf(line: EstimateLine): string {
    return this.productsById().get(this.productIdOf(line))?.photoUrl ?? '';
  }

  /** Nezka lines first, then produce, with a heading row where each group starts. */
  protected readonly rows = computed(() => {
    const grouped = groupLines(this.lines());
    const mixed = grouped.some((g) => isProduceLine(g.item.line));
    return grouped.map((g, i) => {
      const produce = isProduceLine(g.item.line);
      const starts = i === 0 || produce !== isProduceLine(grouped[i - 1].item.line);
      return {
        draft: g.item,
        index: g.index,
        key: lineKey(g.item.line),
        produce,
        heading: mixed && starts ? (produce ? 'produce' : 'product') : null,
      } as const;
    });
  });

  /** "Lista $35.00" under a produce price that differs from the Prices page. */
  protected listPriceNote(d: LineDraft): string | null {
    if (!isProduceLine(d.line)) return null;
    const typed = parsePrice(d.price);
    if (!d.line.listPrice) return this.t().estimates.form.noListPrice;
    if (typed === null || typed === d.line.listPrice) return null;
    return this.t().estimates.form.listPrice(formatMoney(d.line.listPrice));
  }

  // Totals follow what is typed; invalid values count as zero until fixed.
  protected readonly lineValues = computed(() =>
    this.lines().map((d) => {
      const v = parsed(d);
      return {
        produce: isProduceLine(d.line),
        boxesInvalid: v.boxes === null,
        priceInvalid: v.price === null,
        total: lineTotal({ boxes: v.boxes ?? 0, pricePerBox: v.price ?? 0 }),
      };
    }),
  );
  protected readonly summary = computed(() =>
    totals(
      this.lines().map((d) => {
        const v = parsed(d);
        return { kind: d.line.kind, boxes: v.boxes ?? 0, pricePerBox: v.price ?? 0 };
      }),
    ),
  );
  /** Lines as typed, with the box weight the catalog has now when the line has none. */
  protected readonly weightLines = computed(() =>
    withCatalogWeights(
      this.lines().map((d) => ({
        ...d.line,
        productId: this.productIdOf(d.line),
        boxes: parsed(d).boxes ?? 0,
      })),
      this.productsById(),
    ),
  );
  protected readonly money = formatMoney;
  protected readonly unitPrice = unitPrice;
  protected count(n: number): string {
    return n.toLocaleString('en-US');
  }

  protected setBoxes(index: number, value: string): void {
    this.lines.update((list) => list.map((d, i) => (i === index ? { ...d, boxes: value } : d)));
  }

  protected setPrice(index: number, value: string): void {
    this.lines.update((list) => list.map((d, i) => (i === index ? { ...d, price: value } : d)));
  }

  /** Shows the price as 24.00 once the person leaves the field. */
  protected tidyPrice(index: number): void {
    const draft = this.lines()[index];
    const price = draft ? parsePrice(draft.price) : null;
    if (price !== null) this.setPrice(index, priceText(price) || '0.00');
  }

  protected readonly lineNotice = signal('');

  protected removeLine(index: number): void {
    const name = this.lines()[index]?.line.description ?? '';
    this.lines.update((list) => list.filter((_, i) => i !== index));
    this.lineNotice.set(this.t().estimates.form.removed(name));
    this.pickInput()?.nativeElement.focus();
  }

  // Product picker: an accessible combobox over the active catalog.
  private readonly pickInput = viewChild<ElementRef<HTMLInputElement>>('pickInput');
  private readonly boxesInput = viewChild<ElementRef<HTMLInputElement>>('boxesInput');
  protected readonly pickQuery = signal('');
  protected readonly pickOpen = signal(false);
  protected readonly activeOption = signal(0);
  protected readonly picked = signal<Product | null>(null);
  protected readonly pickedProduce = signal<Produce | null>(null);
  protected readonly source = signal<PickSource>('product');
  protected readonly addBoxes = signal('1');
  protected readonly pickError = signal(false);

  protected readonly options = computed(() => {
    if (this.source() !== 'product') return [];
    const q = this.pickQuery();
    return (this.liveProducts.products() ?? [])
      .filter((p) => p.active && matchesProductSearch(p, q))
      .slice(0, MAX_OPTIONS);
  });
  protected readonly produceOptions = computed(() => {
    if (this.source() !== 'produce') return [];
    const q = this.pickQuery();
    return (this.liveProduce.items() ?? [])
      .filter((p) => p.active && matchesProduceSearch(p, q))
      .slice(0, MAX_OPTIONS);
  });
  private readonly optionCount = computed(
    () => this.options().length + this.produceOptions().length,
  );

  /** Switches the picker between the Nezka catalog and Produce, clearing the search. */
  protected setSource(source: PickSource): void {
    if (this.source() === source) return;
    this.source.set(source);
    this.picked.set(null);
    this.pickedProduce.set(null);
    this.pickQuery.set('');
    this.pickError.set(false);
    this.activeOption.set(0);
    this.pickOpen.set(false);
  }

  /** Products already on the estimate: the picker shows them but does not offer them again. */
  private readonly addedIds = computed(
    () =>
      new Set(
        this.lines()
          .map((d) => this.productIdOf(d.line))
          .filter(Boolean),
      ),
  );

  protected isAdded(p: Product): boolean {
    return this.addedIds().has(p.id);
  }

  private readonly addedProduceIds = computed(
    () =>
      new Set(
        this.lines()
          .filter((d) => isProduceLine(d.line))
          .map((d) => d.line.produceId),
      ),
  );

  protected isProduceAdded(p: Produce): boolean {
    return this.addedProduceIds().has(p.id);
  }

  protected produceLabel(p: Produce): string {
    return [p.code, p.name].filter(Boolean).join(' · ');
  }

  protected optionLabel(p: Product): string {
    return p.ref ? `${p.ref}. ${p.description}` : p.description;
  }

  protected onPickInput(value: string): void {
    this.pickQuery.set(value);
    this.picked.set(null);
    this.pickedProduce.set(null);
    this.pickError.set(false);
    this.activeOption.set(0);
    this.pickOpen.set(true);
  }

  protected onPickKeydown(event: KeyboardEvent): void {
    const count = this.optionCount();
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (!this.pickOpen()) this.pickOpen.set(true);
        else if (count) this.activeOption.set((this.activeOption() + 1) % count);
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (count) this.activeOption.set((this.activeOption() - 1 + count) % count);
        break;
      case 'Enter': {
        event.preventDefault();
        const i = this.activeOption();
        const option = this.pickOpen() ? this.options()[i] : null;
        const fresh = this.pickOpen() ? this.produceOptions()[i] : null;
        if (option) {
          if (!this.isAdded(option)) this.choose(option);
        } else if (fresh) {
          if (!this.isProduceAdded(fresh)) this.chooseProduce(fresh);
        } else if (this.picked() || this.pickedProduce()) this.addPicked();
        break;
      }
      case 'Escape':
        if (this.pickOpen()) {
          event.preventDefault();
          this.pickOpen.set(false);
        }
        break;
    }
  }

  protected choose(p: Product): void {
    if (this.isAdded(p)) return;
    this.picked.set(p);
    this.pickQuery.set(this.optionLabel(p));
    this.pickOpen.set(false);
    this.pickError.set(false);
    const boxes = this.boxesInput()?.nativeElement;
    boxes?.focus();
    boxes?.select();
  }

  protected chooseProduce(p: Produce): void {
    if (this.isProduceAdded(p)) return;
    this.pickedProduce.set(p);
    this.pickQuery.set(this.produceLabel(p));
    this.pickOpen.set(false);
    this.pickError.set(false);
    const qty = this.boxesInput()?.nativeElement;
    qty?.focus();
    qty?.select();
  }

  /** Closes the list when focus leaves the picker (but not on a click inside it). */
  protected onPickFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    const box = (event.currentTarget as HTMLElement | null) ?? null;
    if (!next || !box?.contains(next)) this.pickOpen.set(false);
  }

  protected readonly addBoxesInvalid = computed(() => parseBoxes(this.addBoxes()) === null);

  protected addPicked(): void {
    if (this.source() === 'produce') {
      this.addPickedProduce();
      return;
    }
    const product = this.picked();
    if (!product) {
      this.pickError.set(true);
      this.pickInput()?.nativeElement.focus();
      return;
    }
    const boxes = parseBoxes(this.addBoxes());
    if (boxes === null || this.lines().length >= MAX_LINES) return;
    const index = this.lines().findIndex((d) => d.line.productId === product.id);
    if (index >= 0) {
      // Already on the estimate: add the boxes to its line, like the desktop app.
      this.lines.update((list) =>
        list.map((d, i) =>
          i === index ? { ...d, boxes: String((parseBoxes(d.boxes) ?? 0) + boxes) } : d,
        ),
      );
    } else {
      this.lines.update((list) => [...list, toDraft(lineFromProduct(product, boxes))]);
    }
    this.lineNotice.set(this.t().estimates.form.added(product.description));
    this.picked.set(null);
    this.pickQuery.set('');
    this.addBoxes.set('1');
    this.pickInput()?.nativeElement.focus();
  }

  private addPickedProduce(): void {
    const item = this.pickedProduce();
    if (!item) {
      this.pickError.set(true);
      this.pickInput()?.nativeElement.focus();
      return;
    }
    const quantity = parseBoxes(this.addBoxes());
    if (quantity === null || this.lines().length >= MAX_LINES) return;
    const index = this.lines().findIndex(
      (d) => isProduceLine(d.line) && d.line.produceId === item.id,
    );
    if (index >= 0) {
      this.lines.update((list) =>
        list.map((d, i) =>
          i === index ? { ...d, boxes: String((parseBoxes(d.boxes) ?? 0) + quantity) } : d,
        ),
      );
    } else {
      this.lines.update((list) => [...list, toDraft(lineFromProduce(item, quantity))]);
    }
    this.lineNotice.set(this.t().estimates.form.added(item.name));
    this.pickedProduce.set(null);
    this.pickQuery.set('');
    this.addBoxes.set('1');
    this.pickInput()?.nativeElement.focus();
  }

  // Saving.
  protected readonly error = signal<ErrorKey | null>(null);
  protected readonly problems = signal<string[]>([]);

  /** The estimate as it would be saved, or null when lines have invalid values. */
  private currentData(): EstimateData | null {
    const lines: EstimateLine[] = [];
    for (const d of this.lines()) {
      const v = parsed(d);
      if (v.boxes === null || v.price === null) return null;
      lines.push({
        ...d.line,
        productId: this.productIdOf(d.line),
        boxes: v.boxes,
        pricePerBox: v.price,
      });
    }
    return normalizeEstimate({ ...this.header(), lines });
  }

  /** True when what is on screen differs from what was saved. */
  protected readonly dirty = computed(() => {
    const saved = this.existing.value();
    if (!saved) return true;
    const current = this.currentData();
    if (!current) return true;
    const before = normalizeEstimate({
      number: saved.number,
      clientId: saved.clientId,
      date: saved.date,
      reference: saved.reference,
      status: saved.status,
      notes: saved.notes,
      // Linking a line to its product is not a change the person made.
      lines: saved.lines.map((l) => ({ ...l, productId: this.productIdOf(l) })),
    });
    return JSON.stringify(before) !== JSON.stringify(current);
  });

  protected readonly estimateForm = form(
    this.header,
    (path) => {
      required(path.clientId);
      required(path.number);
      maxLength(path.number, ESTIMATE_MAX_LENGTH.number);
      validate(path.number, ({ value }) =>
        !value().trim() || isValidNumber(value()) ? null : { kind: 'estimateNumber' },
      );
      maxLength(path.reference, ESTIMATE_MAX_LENGTH.reference);
      maxLength(path.notes, ESTIMATE_MAX_LENGTH.notes);
      validate(path.date, ({ value }) => (isIsoDate(value()) ? null : { kind: 'date' }));
    },
    {
      submission: {
        action: async () => {
          this.error.set(null);
          const f = this.t().estimates.form;
          const data = this.currentData();
          const problems: string[] = [];
          if (!this.lines().length) problems.push(f.needLines);
          if (!data) problems.push(f.badLines);
          const client = this.liveClients.clients()?.find((c) => c.id === this.header().clientId);
          if (!client) problems.push(f.needClient);
          this.problems.set(problems);
          if (problems.length || !data || !client) return;
          const id = this.id();
          let number = data.number;
          try {
            // A new estimate that kept the suggested number takes the next free one if
            // someone else saved that number first.
            const autoNumber = !id && data.number === this.suggested.value();
            ({ number } = await this.estimates.save(id, data, client, { autoNumber }));
          } catch (e) {
            if (e instanceof EstimateNumberTakenError) {
              this.problems.set([f.numberTaken(e.number)]);
            } else {
              this.error.set(errorKey(e));
            }
            return;
          }
          this.notices.show({
            tone: 'success',
            text: () =>
              id ? this.t().estimates.updated(number) : this.t().estimates.created(number),
          });
          await this.router.navigateByUrl('/estimates');
        },
      },
    },
  );

  constructor() {
    inject(UnsavedChanges).watch(() =>
      this.editing() ? this.dirty() : this.estimateForm().dirty() || this.lines().length > 0,
    );
  }

  /** Shows every problem at once when the person tries to save. */
  protected onSubmitAttempt(): void {
    const f = this.t().estimates.form;
    const problems: string[] = [];
    if (!this.header().clientId) problems.push(f.needClient);
    if (!this.lines().length) problems.push(f.needLines);
    else if (!this.currentData()) problems.push(f.badLines);
    this.problems.set(problems);
  }

  // PDF of the saved estimate, in the layout last used for this client on this device.
  private readonly storage = this.document.defaultView?.localStorage ?? null;
  protected readonly layout = linkedSignal<PdfLayout>(() => {
    const saved = this.readLayout(this.header().clientId);
    return saved === 'simple' ? 'simple' : 'full';
  });

  private readLayout(clientId: string): string | null {
    if (!clientId) return null;
    try {
      return this.storage?.getItem(LAYOUT_KEY + clientId) ?? null;
    } catch {
      return null;
    }
  }

  protected setLayout(layout: PdfLayout): void {
    this.layout.set(layout);
    const clientId = this.header().clientId;
    if (!clientId) return;
    try {
      this.storage?.setItem(LAYOUT_KEY + clientId, layout);
    } catch {
      // Private mode: the choice is not remembered, the PDF still uses it.
    }
  }

  protected readonly pdfBusy = signal(false);
  protected readonly pdfFailed = signal(false);

  protected async makePdf(open: boolean): Promise<void> {
    const saved = this.existing.value();
    if (!saved || this.dirty() || this.pdfBusy()) return;
    // A tab opened right away is not blocked as a pop-up; the PDF goes into it when ready.
    const tab = open ? this.document.defaultView?.open('', '_blank') : null;
    this.pdfBusy.set(true);
    this.pdfFailed.set(false);
    try {
      const blob = await this.pdf.proforma(saved, this.layout());
      if (open) this.pdf.open(blob, tab ?? null);
      else this.pdf.download(blob, proformaFileName(saved));
    } catch {
      tab?.close();
      this.pdfFailed.set(true);
    } finally {
      this.pdfBusy.set(false);
    }
  }

  // Invoice: an accepted, saved estimate becomes one; afterwards it links to it.
  private readonly invoicesService = inject(InvoicesService);
  protected readonly invoice = resource({
    params: () => this.id(),
    loader: ({ params }) => this.invoicesService.forEstimate(params),
  });
  protected readonly canConvert = computed(
    () => this.existing.value()?.status === 'accepted' && !this.dirty(),
  );
  protected readonly converting = signal(false);

  protected async convert(): Promise<void> {
    const estimate = this.existing.value();
    if (!estimate || !this.canConvert() || this.converting() || this.invoice.value()) return;
    this.converting.set(true);
    this.error.set(null);
    let number: string;
    try {
      number = await this.invoicesService.createFromEstimate(estimate);
    } catch (e) {
      this.error.set(errorKey(e));
      return;
    } finally {
      this.converting.set(false);
    }
    this.notices.show({ tone: 'success', text: () => this.t().invoices.created(number) });
    await this.router.navigate(['/invoices', number]);
  }

  // Deleting, behind a confirmation dialog (administrators only).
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
    const estimate = this.existing.value();
    if (!estimate) return;
    this.deleting.set(true);
    this.deleteError.set(null);
    try {
      await this.estimates.remove(estimate.id);
    } catch (e) {
      this.deleteError.set(errorKey(e));
      return;
    } finally {
      this.deleting.set(false);
    }
    this.closeDelete();
    const number = estimate.number;
    this.notices.show({ tone: 'success', text: () => this.t().estimates.deleted(number) });
    await this.router.navigateByUrl('/estimates');
  }
}

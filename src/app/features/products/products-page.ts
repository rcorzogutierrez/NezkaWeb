import {
  Component,
  DOCUMENT,
  afterNextRender,
  computed,
  Injector,
  inject,
  input,
  linkedSignal,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { ProductThumb } from '../../shared/ui/product-thumb';
import { PhotoZoom } from '../../shared/ui/photo-zoom';
import { Router, RouterLink } from '@angular/router';
import {
  LucideBarcode,
  LucideChevronDown,
  LucideFileSpreadsheet,
  LucideImageOff,
  LucideLock,
  LucidePackage,
  LucidePencil,
  LucidePlus,
  LucideSearch,
  LucideRuler,
  LucideTag,
  LucideGlobe,
  LucideTriangleAlert,
  LucideWeight,
  LucideX,
  LucideZoomIn,
} from '@lucide/angular';
import { displayDate, todayIso } from '../../core/estimates/estimate';
import { I18nService } from '../../core/i18n/i18n.service';
import { PdfService } from '../../core/pdf/pdf.service';
import {
  MISSING_INFO,
  type MissingInfo,
  type Product,
  formatMoney,
  unitPrice,
} from '../../core/products/product';
import { CostSheetButton } from './cost-sheet-button';
import { ProductCostsService } from '../../core/products/product-costs.service';
import { ProductsService } from '../../core/products/products.service';
import { sizeConversions, sortOutSizes } from '../../core/products/size';
import { convertWeight, formatWeight } from '../../core/estimates/weight';
import {
  NO_CATEGORY,
  categoryCounts,
  categoryNames,
  matchesCategory,
  pendingCategories,
} from '../../core/products/category';
import {
  pendingSupplierWeights,
  unmatchedSupplierRows,
} from '../../core/products/supplier-weights';
import {
  type MissingFilter,
  STATUS_FILTERS,
  type StatusFilter,
  filterProducts,
  listQueryParams,
  readMissing,
  readStatus,
} from '../../core/products/list-filter';
import { pendingUpcConfirmations } from '../../core/products/upc-confirm';
import { pendingWebDescriptions } from '../../core/products/web-descriptions';
import { pendingProductCodes } from '../../core/products/quickbooks-codes';
import { ProduceService } from '../../core/produce/produce.service';
import { pendingProduceCodes } from '../../core/produce/quickbooks-match';
import { type CodesWork, QuickbooksCodes } from './quickbooks-codes';
import { fold } from '../../core/clients/client';
import { FormAlert } from '../../shared/ui/form-alert';
import { type Notice, NoticeService } from '../../shared/ui/notice.service';
import {
  DEFAULT_PAGE_SIZE,
  Paginator,
  pageOf,
  pageSizeOf,
  pageSlice,
} from '../../shared/ui/paginator';
import { StatusBadge } from '../../shared/ui/status-badge';
import { EmptyState } from '../../shared/ui/empty-state';
import { ListSkeleton } from '../../shared/ui/list-skeleton';

/** Device storage of the produce items and products left without a QuickBooks code. */
const SKIPPED_CODES_KEY = 'nezka.qbCodes.skipped';

/** The catalog with photos, search, status and missing-data filters and pages (all kept in the URL). */
@Component({
  selector: 'app-products-page',
  imports: [
    ListSkeleton,
    EmptyState,
    ProductThumb,
    PhotoZoom,
    RouterLink,
    LucideZoomIn,
    LucideBarcode,
    LucideChevronDown,
    LucideFileSpreadsheet,
    LucideImageOff,
    LucideLock,
    LucidePackage,
    LucidePencil,
    LucidePlus,
    LucideSearch,
    LucideRuler,
    LucideTag,
    LucideGlobe,
    LucideTriangleAlert,
    LucideWeight,
    LucideX,
    FormAlert,
    Paginator,
    QuickbooksCodes,
    StatusBadge,
    CostSheetButton,
  ],
  templateUrl: './products-page.html',
})
export class ProductsPage {
  /** The product whose photo is open on the whole screen. */
  protected readonly zoomed = signal<Product | null>(null);
  private readonly zoom = viewChild(PhotoZoom);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly files = inject(PdfService);
  private readonly i18n = inject(I18nService);
  protected readonly t = this.i18n.t;

  readonly q = input<string>();
  readonly status = input<string>();
  readonly missing = input<string>();
  readonly category = input<string>();
  readonly page = input<string>();
  readonly size = input<string>();

  protected readonly statusFilters = STATUS_FILTERS;
  protected readonly missingOptions = MISSING_INFO;
  protected readonly search = linkedSignal(() => this.q() ?? '');
  protected readonly statusFilter = linkedSignal<StatusFilter>(() => readStatus(this.status()));
  protected readonly missingFilter = linkedSignal<MissingFilter>(() => readMissing(this.missing()));
  /** '' is every category, `none` the products without one, else a category name. */
  protected readonly categoryFilter = linkedSignal(() => this.category()?.trim() ?? '');
  protected readonly noCategory = NO_CATEGORY;
  protected readonly pageNumber = linkedSignal(() => pageOf(this.page()));
  protected readonly pageSize = linkedSignal(() => pageSizeOf(this.size()));

  private readonly live = inject(ProductsService).watchAll();
  protected readonly products = this.live.products;
  protected readonly loadFailed = this.live.error;
  protected readonly notice = signal<Notice | null>(inject(NoticeService).take());

  protected readonly counts = computed(() => {
    const list = this.products() ?? [];
    const active = list.filter((p) => p.active).length;
    return { all: list.length, active, inactive: list.length - active };
  });

  /** Every category with how many products it has; the chosen one stays even if empty. */
  protected readonly categories = computed(() => {
    const list = this.products() ?? [];
    const counts = categoryCounts(list);
    const names = categoryNames(list);
    const chosen = this.categoryFilter();
    if (
      chosen &&
      chosen !== NO_CATEGORY &&
      !names.some((n) => matchesCategory({ category: n }, chosen))
    ) {
      names.push(chosen);
    }
    return {
      all: list.length,
      none: counts.get(NO_CATEGORY) ?? 0,
      names: names.map((name) => ({ name, count: counts.get(fold(name)) ?? 0 })),
    };
  });

  /** The same choices as chips, for phones. */
  protected readonly categoryChips = computed(() => {
    const t = this.t().products;
    const { names, none } = this.categories();
    return [
      { value: '', label: t.categoryAll },
      ...names.map((c) => ({ value: c.name, label: c.name })),
      ...(none ? [{ value: NO_CATEGORY, label: t.categoryNone }] : []),
    ];
  });

  private readonly filter = computed(() => ({
    q: this.search(),
    status: this.statusFilter(),
    missing: this.missingFilter(),
    category: this.categoryFilter(),
  }));

  protected readonly shown = computed(() =>
    filterProducts(this.products() ?? [], this.filter(), this.costs()),
  );

  /** Carried to a product's form, so Previous / Next and "Back" follow this same list. */
  protected readonly linkParams = computed(() =>
    listQueryParams(this.filter(), this.pageNumber(), this.pageSize()),
  );

  /** Only the rows of the current page are drawn; filters, counts and exports use them all. */
  protected readonly pageRows = computed(() =>
    pageSlice(this.shown(), this.pageNumber(), this.pageSize()),
  );

  protected readonly money = formatMoney;
  protected readonly unitPrice = unitPrice;
  /** Private costs by product id; loaded (and shown) only for administrators. */
  protected readonly costs = inject(ProductCostsService).watchAll();

  protected missingText(lacks: readonly MissingInfo[]): string {
    const short = this.t().products.missingShort;
    return lacks.map((m) => short[m]).join(', ');
  }

  // Gross weights from the supplier's list, for the products that have none yet.
  private readonly productsService = inject(ProductsService);
  protected readonly supplierWeights = computed(() =>
    pendingSupplierWeights(this.products() ?? []),
  );
  protected readonly unmatchedRows = computed(() => unmatchedSupplierRows(this.products() ?? []));
  protected readonly loadingWeights = signal(false);

  // Products with a UPC whose notes still say "UPC por confirmar": confirmed together once checked.
  protected readonly pendingUpcs = computed(() => pendingUpcConfirmations(this.products() ?? []));
  protected readonly upcsToConfirm = computed(() =>
    this.pendingUpcs().filter((u) => !u.suspicious),
  );
  protected readonly suspiciousUpcs = computed(() =>
    this.pendingUpcs().filter((u) => u.suspicious),
  );
  protected readonly confirmingUpcs = signal(false);

  protected async confirmUpcs(): Promise<void> {
    const ready = this.upcsToConfirm();
    if (this.confirmingUpcs() || !ready.length) return;
    this.confirmingUpcs.set(true);
    try {
      await this.productsService.setNotes(
        ready.map(({ product, notes }) => ({ id: product.id, notes })),
      );
      const n = ready.length;
      this.notice.set({ tone: 'success', text: () => this.t().products.upcConfirm.confirmed(n) });
    } catch {
      this.notice.set({ tone: 'error', text: () => this.t().products.upcConfirm.failed });
    } finally {
      this.confirmingUpcs.set(false);
    }
  }

  // Suggested categories for Refs 01 to 103, loaded once the person checks them.
  protected readonly suggestedCategories = computed(() => pendingCategories(this.products() ?? []));
  protected readonly loadingCategories = signal(false);

  protected async loadCategories(): Promise<void> {
    const pending = this.suggestedCategories();
    if (this.loadingCategories() || !pending.length) return;
    this.loadingCategories.set(true);
    try {
      await this.productsService.setCategories(
        pending.map(({ product, category }) => ({ id: product.id, category })),
      );
      const n = pending.length;
      this.notice.set({ tone: 'success', text: () => this.t().products.categories.loaded(n) });
    } catch {
      this.notice.set({ tone: 'error', text: () => this.t().products.categories.failed });
    } finally {
      this.loadingCategories.set(false);
    }
  }

  // Web page descriptions written for the Nezka products, for the ones that have none yet.
  // The texts are only fetched while some product still has both descriptions empty.
  private readonly webDescriptionTexts = resource({
    params: () =>
      (this.products() ?? []).some(
        (p) => p.ref.trim() && !p.webDescriptionEs.trim() && !p.webDescriptionEn.trim(),
      )
        ? true
        : undefined,
    loader: async () =>
      (await import('../../core/products/web-descriptions.data')).WEB_DESCRIPTIONS,
  });
  protected readonly pendingWebTexts = computed(() => {
    const texts = this.webDescriptionTexts.value();
    return texts ? pendingWebDescriptions(this.products() ?? [], texts) : [];
  });
  protected readonly loadingWebTexts = signal(false);
  protected readonly webTextsPage = signal(1);
  protected readonly webTextsPageSize = signal<number>(DEFAULT_PAGE_SIZE);
  protected readonly webTextsRows = computed(() =>
    pageSlice(this.pendingWebTexts(), this.webTextsPage(), this.webTextsPageSize()),
  );

  protected async loadWebTexts(): Promise<void> {
    const pending = this.pendingWebTexts();
    if (this.loadingWebTexts() || !pending.length) return;
    this.loadingWebTexts.set(true);
    try {
      await this.productsService.setWebDescriptions(
        pending.map(({ product, es, en }) => ({ id: product.id, es, en })),
      );
      const n = pending.length;
      this.notice.set({ tone: 'success', text: () => this.t().products.webTexts.loaded(n) });
    } catch {
      this.notice.set({ tone: 'error', text: () => this.t().products.webTexts.failed });
    } finally {
      this.loadingWebTexts.set(false);
    }
  }

  // QuickBooks codes from the item list: products by Ref., produce items by name. Items the
  // person left "without a code for now" are remembered on this device and not asked again.
  private readonly storage = inject(DOCUMENT).defaultView?.localStorage ?? null;
  private readonly produce = inject(ProduceService).watchAll();
  protected readonly skippedCodes = signal<ReadonlySet<string>>(this.readSkipped());
  /** The item list is only fetched while some produce item still has no code. */
  private readonly quickbooksItems = resource({
    params: () => {
      const skipped = this.skippedCodes();
      return (this.produce.items() ?? []).some((p) => !p.code.trim() && !skipped.has(p.id))
        ? true
        : undefined;
    },
    loader: async () => (await import('../../core/produce/quickbooks-items')).QUICKBOOKS_ITEMS,
  });
  protected readonly codesWork = computed<CodesWork>(() => {
    const skipped = this.skippedCodes();
    const products = pendingProductCodes(this.products() ?? [], skipped);
    const produce = this.produce.items();
    const pendingProduce = (produce ?? []).filter((p) => !p.code.trim() && !skipped.has(p.id));
    const items = this.quickbooksItems.value();
    return {
      ...products,
      produce: !produce
        ? undefined
        : !pendingProduce.length
          ? { choose: [], unmatched: 0 }
          : items
            ? pendingProduceCodes(produce, items, skipped)
            : undefined,
    };
  });
  protected readonly hasCodesWork = computed(() => {
    const w = this.codesWork();
    return !!(w.ready.length || w.choose.length || w.produce?.choose.length);
  });

  private readSkipped(): ReadonlySet<string> {
    try {
      const raw: unknown = JSON.parse(this.storage?.getItem(SKIPPED_CODES_KEY) ?? '[]');
      return new Set(Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : []);
    } catch {
      return new Set();
    }
  }

  protected skipCodes(ids: readonly string[]): void {
    if (!ids.length) return;
    const next = new Set([...this.skippedCodes(), ...ids]);
    this.skippedCodes.set(next);
    try {
      this.storage?.setItem(SKIPPED_CODES_KEY, JSON.stringify([...next]));
    } catch {
      // Private mode or full storage: they are asked again next time, nothing else breaks.
    }
  }

  protected codesLoaded(n: number | null): void {
    this.notice.set(
      n === null
        ? { tone: 'error', text: () => this.t().products.qbCodes.failed }
        : { tone: 'success', text: () => this.t().products.qbCodes.loaded(n) },
    );
  }

  // Sizes saved as free text become number + unit, after the person checks the changes.
  protected readonly sizes = computed(() => sortOutSizes(this.products() ?? []));

  /** Titles of the data clean-up jobs that still have something to do, for the closed bar. */
  protected readonly dataTasks = computed(() => {
    const p = this.t().products;
    const s = this.sizes();
    return [
      s.changes.length || s.review.length ? p.sizes.title : '',
      this.pendingUpcs().length ? p.upcConfirm.title : '',
      this.suggestedCategories().length ? p.categories.title : '',
      this.pendingWebTexts().length ? p.webTexts.title : '',
      this.supplierWeights().length ? p.supplierWeights.title : '',
      this.hasCodesWork() ? p.qbCodes.title : '',
    ].filter(Boolean);
  });
  protected readonly savingSizes = signal(false);
  protected readonly sizeGroups = computed(() => {
    const changes = this.sizes().changes;
    return (['one', 'two', 'measure'] as const).map((kind) => ({
      kind,
      items: changes.filter((c) => c.kind === kind),
    }));
  });

  protected async saveSizes(): Promise<void> {
    const changes = this.sizes().changes;
    if (this.savingSizes() || !changes.length) return;
    this.savingSizes.set(true);
    try {
      await this.productsService.setSizes(
        changes.map(({ product, size, sizeValue, sizeUnit }) => ({
          id: product.id,
          size,
          sizeValue,
          sizeUnit,
        })),
      );
      const n = changes.length;
      this.notice.set({ tone: 'success', text: () => this.t().products.sizes.saved(n) });
    } catch {
      this.notice.set({ tone: 'error', text: () => this.t().products.sizes.failed });
    } finally {
      this.savingSizes.set(false);
    }
  }

  /** The size in its other unit, under the size: "99.79 g" under "3.52 oz". */
  protected otherUnit(p: Product): string | null {
    if (!p.sizeUnit || p.sizeUnit === 'text' || !p.sizeValue) return null;
    return sizeConversions(p.sizeValue, p.sizeUnit).split(' · ')[0] || null;
  }
  protected readonly weight = formatWeight;
  protected conversions(lb: number): string {
    const all = convertWeight(lb, 'lb');
    return `${formatWeight(all.oz)} oz · ${formatWeight(all.kg)} kg · ${formatWeight(all.g)} g`;
  }

  protected async loadSupplierWeights(): Promise<void> {
    const pending = this.supplierWeights();
    if (this.loadingWeights() || !pending.length) return;
    this.loadingWeights.set(true);
    try {
      await this.productsService.setBoxWeights(
        pending.map(({ product, lb }) => ({ id: product.id, lb })),
      );
      const n = pending.length;
      this.notice.set({ tone: 'success', text: () => this.t().products.supplierWeights.loaded(n) });
    } catch {
      this.notice.set({ tone: 'error', text: () => this.t().products.supplierWeights.failed });
    } finally {
      this.loadingWeights.set(false);
    }
  }

  // "Costos y pesos" (administrators): the listed products with their private cost.
  protected readonly costSheetFailed = signal(false);
  protected readonly listedProducts = computed(() => this.shown().map(({ product }) => product));
  /** The filters in words for the sheet's heading: "Bebidas · Activos · Búsqueda: coco". */
  protected readonly costSheetScope = computed(() => {
    const t = this.t().products;
    const category = this.categoryFilter();
    const status = this.statusFilter();
    const missing = this.missingFilter();
    const q = this.search().trim();
    return [
      category === NO_CATEGORY ? t.categoryNone : category || t.categoryAll,
      status === 'all' ? '' : t.filters[status],
      !missing
        ? ''
        : missing === 'any'
          ? t.missingAny
          : missing === 'cost'
            ? t.missingCost
            : t.missingFilter[missing],
      q ? t.costSheet.search(q) : '',
    ]
      .filter(Boolean)
      .join(' · ');
  });

  // "Exportar faltantes": the listed products that lack something, as an Excel file.
  protected readonly exporting = signal(false);
  protected readonly exportFailed = signal(false);
  protected readonly exportable = computed(() =>
    this.shown()
      .filter(({ missing }) => missing.length > 0)
      .map(({ product }) => product),
  );

  protected async exportMissing(): Promise<void> {
    const products = this.exportable();
    if (this.exporting() || !products.length) return;
    this.exporting.set(true);
    this.exportFailed.set(false);
    try {
      const { missingDataXlsx, missingDataFileName } =
        await import('../../core/products/missing-xlsx');
      const t = this.t().products;
      const filter = this.missingFilter();
      const title =
        filter && filter !== 'any'
          ? `${t.exportSheet.title} (${(filter === 'cost' ? t.missingCost : t.missingFilter[filter]).toLowerCase()})`
          : t.exportSheet.title;
      const date = todayIso();
      const text = { ...t.exportSheet, missingShort: t.missingShort };
      const blob = missingDataXlsx(products, text, displayDate(date, this.i18n.language()), title);
      this.files.download(blob, missingDataFileName(date));
    } catch {
      this.exportFailed.set(true);
    } finally {
      this.exporting.set(false);
    }
  }

  protected setSearch(value: string): void {
    this.search.set(value);
    this.pageNumber.set(1);
    this.syncUrl();
  }

  protected setStatus(value: StatusFilter): void {
    this.statusFilter.set(value);
    this.pageNumber.set(1);
    this.syncUrl();
  }

  protected setMissing(value: string): void {
    this.missingFilter.set(value as MissingFilter);
    this.pageNumber.set(1);
    this.syncUrl();
  }

  protected setCategory(value: string): void {
    this.categoryFilter.set(value);
    this.pageNumber.set(1);
    this.syncUrl();
  }

  protected clear(): void {
    this.search.set('');
    this.categoryFilter.set('');
    this.statusFilter.set('all');
    this.missingFilter.set('');
    this.pageNumber.set(1);
    this.syncUrl();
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
    void this.router.navigate([], { queryParams: this.linkParams(), replaceUrl: true });
  }

  /** Opens a product's photo on the whole screen, straight from the list. */
  protected zoomPhoto(product: Product): void {
    this.zoomed.set(product);
    afterNextRender(() => this.zoom()?.open(), { injector: this.injector });
  }
}

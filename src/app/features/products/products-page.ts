import { Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { NgOptimizedImage } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import {
  LucideBarcode,
  LucideFileSpreadsheet,
  LucideImageOff,
  LucidePackage,
  LucidePencil,
  LucidePlus,
  LucideSearch,
  LucideRuler,
  LucideTag,
  LucideWeight,
  LucideX,
} from '@lucide/angular';
import { displayDate, todayIso } from '../../core/estimates/estimate';
import { I18nService } from '../../core/i18n/i18n.service';
import { PdfService } from '../../core/pdf/pdf.service';
import {
  MISSING_INFO,
  type MissingInfo,
  type Product,
  formatMoney,
  matchesProductSearch,
  missingInfo,
  unitPrice,
} from '../../core/products/product';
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
import { pendingUpcConfirmations } from '../../core/products/upc-confirm';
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

type StatusFilter = 'all' | 'active' | 'inactive';
const STATUS_FILTERS: readonly StatusFilter[] = ['all', 'active', 'inactive'];
/** `any` lists products missing something; a MissingInfo lists those missing that one item. */
type MissingFilter = '' | 'any' | MissingInfo;

/** The catalog with photos, search, status and missing-data filters and pages (all kept in the URL). */
@Component({
  selector: 'app-products-page',
  imports: [
    NgOptimizedImage,
    RouterLink,
    LucideBarcode,
    LucideFileSpreadsheet,
    LucideImageOff,
    LucidePackage,
    LucidePencil,
    LucidePlus,
    LucideSearch,
    LucideRuler,
    LucideTag,
    LucideWeight,
    LucideX,
    FormAlert,
    Paginator,
    StatusBadge,
  ],
  templateUrl: './products-page.html',
})
export class ProductsPage {
  private readonly router = inject(Router);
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
  protected readonly statusFilter = linkedSignal<StatusFilter>(() => {
    const s = this.status() as StatusFilter;
    return STATUS_FILTERS.includes(s) ? s : 'all';
  });
  protected readonly missingFilter = linkedSignal<MissingFilter>(() => {
    const m = this.missing() ?? '';
    return m === 'any' || MISSING_INFO.includes(m as MissingInfo) ? (m as MissingFilter) : '';
  });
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

  protected readonly shown = computed(() => {
    const status = this.statusFilter();
    const missing = this.missingFilter();
    const category = this.categoryFilter();
    const search = this.search();
    return (this.products() ?? [])
      .map((p) => ({ product: p, missing: missingInfo(p) }))
      .filter(
        ({ product, missing: lacks }) =>
          (status === 'all' || product.active === (status === 'active')) &&
          (missing === '' || (missing === 'any' ? lacks.length > 0 : lacks.includes(missing))) &&
          matchesCategory(product, category) &&
          matchesProductSearch(product, search),
      );
  });

  /** Only the rows of the current page are drawn; filters, counts and exports use them all. */
  protected readonly pageRows = computed(() =>
    pageSlice(this.shown(), this.pageNumber(), this.pageSize()),
  );

  protected readonly money = formatMoney;
  protected readonly unitPrice = unitPrice;
  protected readonly skeletonRows = [0, 1, 2, 3, 4];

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

  // Sizes saved as free text become number + unit, after the person checks the changes.
  protected readonly sizes = computed(() => sortOutSizes(this.products() ?? []));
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
          ? `${t.exportSheet.title} (${t.missingFilter[filter].toLowerCase()})`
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
    const q = this.search().trim();
    const status = this.statusFilter();
    const missing = this.missingFilter();
    void this.router.navigate([], {
      queryParams: {
        q: q || null,
        status: status === 'all' ? null : status,
        missing: missing || null,
        category: this.categoryFilter() || null,
        page: this.pageNumber() > 1 ? this.pageNumber() : null,
        size: this.pageSize() === DEFAULT_PAGE_SIZE ? null : this.pageSize(),
      },
      replaceUrl: true,
    });
  }
}

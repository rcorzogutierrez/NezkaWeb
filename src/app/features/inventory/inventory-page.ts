import {
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  LucideArrowUpDown,
  LucideCamera,
  LucideClipboardList,
  LucideFileSpreadsheet,
  LucideHistory,
  LucidePackagePlus,
  LucidePencil,
  LucidePlus,
  LucideSearch,
  LucideShare2,
  LucideWarehouse,
  LucideX,
} from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';
import {
  STOCK_CHECKS,
  STOCK_SORTS,
  type StockCheck,
  type StockRow,
  type StockSort,
  isStockCheck,
  isStockSort,
  meetsStockCheck,
  qtyText,
  stockRows,
  stockSortKeepsGroups,
  stockSorter,
} from '../../core/inventory/inventory';
import { InventoryService } from '../../core/inventory/inventory.service';
import {
  PRODUCE_CATEGORIES,
  type Produce,
  type ProduceCategory,
  matchesProduceSearch,
  meetsBrandFilter,
  produceName,
} from '../../core/produce/produce';
import { BrandFilter } from '../../shared/produce/brand-filter';
import { BrandPicker } from '../../shared/produce/brand-picker';
import { BrandsButton } from '../../shared/produce/brands-button';
import { ProduceService } from '../../core/produce/produce.service';
import { FormAlert } from '../../shared/ui/form-alert';
import { type Notice, NoticeService } from '../../shared/ui/notice.service';
import {
  DEFAULT_PAGE_SIZE,
  Paginator,
  pageOf,
  pageSizeOf,
  pageSlice,
} from '../../shared/ui/paginator';
import { StockLevelBadge } from './stock-badges';
import { StockDialog } from './stock-dialog';
import { CountAlert } from './count-alert';
import { StockExport } from './stock-export';
import { stockListScope } from '../../core/pdf/stock-list';
import { daysAgo, importSpan } from './inventory-text';
import { EmptyState } from '../../shared/ui/empty-state';
import { ListSkeleton } from '../../shared/ui/list-skeleton';

type Row =
  | { readonly kind: 'group'; readonly category: ProduceCategory }
  | { readonly kind: 'item'; readonly row: StockRow };

/** How many boxes there are of each fresh item (`/inventory`). */
@Component({
  selector: 'app-inventory-page',
  imports: [
    ListSkeleton,
    EmptyState,
    RouterLink,
    LucideArrowUpDown,
    LucideCamera,
    LucideClipboardList,
    LucideFileSpreadsheet,
    LucideHistory,
    LucidePackagePlus,
    LucidePencil,
    LucidePlus,
    LucideSearch,
    LucideShare2,
    LucideWarehouse,
    LucideX,
    FormAlert,
    Paginator,
    StockLevelBadge,
    StockDialog,
    StockExport,
    CountAlert,
    BrandFilter,
    BrandPicker,
    BrandsButton,
  ],
  templateUrl: './inventory-page.html',
})
export class InventoryPage {
  private readonly inventory = inject(InventoryService);
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  protected readonly t = this.i18n.t;

  /** `?page=`, `?size=`, `?sort=` and `?check=` from the URL. */
  readonly page = input<string>();
  readonly size = input<string>();
  readonly sort = input<string>();
  readonly check = input<string>();
  /** `?brand=`: one brand, `-` for the items without one. */
  readonly brand = input<string>();

  private readonly produce = inject(ProduceService).watchAll();
  private readonly live = this.inventory.watchStock();
  protected readonly loadFailed = computed(() => this.produce.error() || this.live.error());
  protected readonly loading = computed(
    () => !this.loadFailed() && (!this.produce.items() || !this.live.stock()),
  );

  protected readonly lastImport = resource({ loader: () => this.inventory.lastImport() });

  protected readonly notice = signal<Notice | null>(inject(NoticeService).take());

  protected readonly all = computed(() =>
    stockRows(this.produce.items() ?? [], this.live.stock() ?? new Map()),
  );

  protected readonly counts = computed(() => {
    const rows = this.all();
    return {
      inStock: rows.filter((r) => (r.stock?.qty ?? 0) > 0).length,
      low: rows.filter((r) => r.level === 'low').length,
      out: rows.filter((r) => r.level === 'out').length,
      noMin: rows.filter((r) => meetsStockCheck(r, 'noMin')).length,
      tracked: rows.filter((r) => r.stock).length,
    };
  });

  protected readonly groupOptions: readonly (ProduceCategory | 'all')[] = [
    'all',
    ...PRODUCE_CATEGORIES,
  ];
  protected readonly sorts = STOCK_SORTS;
  protected readonly checkOptions = STOCK_CHECKS;

  protected readonly search = signal('');
  protected readonly category = signal<ProduceCategory | 'all'>('all');
  protected readonly checkOn = linkedSignal<StockCheck | null>(() => {
    const c = this.check();
    return isStockCheck(c) ? c : null;
  });
  protected readonly brandFilter = linkedSignal<string | null>(() => this.brand() || null);
  protected readonly items = computed(() => this.all().map((r) => r.item));
  private readonly brandPicker = viewChild(BrandPicker);
  protected readonly sortBy = linkedSignal<StockSort>(() => {
    const s = this.sort();
    return isStockSort(s) ? s : 'need';
  });

  protected readonly shown = computed(() => {
    const cat = this.category();
    const check = this.checkOn();
    return this.all()
      .filter(
        (r) =>
          (cat === 'all' || r.item.category === cat) &&
          (!check || meetsStockCheck(r, check)) &&
          meetsBrandFilter(r.item, this.brandFilter()) &&
          matchesProduceSearch(r.item, this.search()),
      )
      .sort(stockSorter(this.sortBy()));
  });

  /** What the list is narrowed to, in English, for the printed PDF. */
  protected readonly scope = computed(() =>
    stockListScope(this.category(), this.checkOn(), this.search()),
  );

  protected readonly pageNumber = linkedSignal(() => pageOf(this.page()));
  protected readonly pageSize = linkedSignal(() => pageSizeOf(this.size()));

  protected readonly rows = computed(() => {
    const rows: Row[] = [];
    const groups = stockSortKeepsGroups(this.sortBy());
    let last: ProduceCategory | null = null;
    for (const row of pageSlice(this.shown(), this.pageNumber(), this.pageSize())) {
      if (groups && row.item.category !== last) {
        rows.push({ kind: 'group', category: row.item.category });
      }
      rows.push({ kind: 'item', row });
      last = row.item.category;
    }
    return rows;
  });

  /** The item whose stock panel is open. */
  protected readonly open = signal<Produce | null>(null);
  protected readonly openRow = computed(() => {
    const item = this.open();
    return item ? (this.all().find((r) => r.item.id === item.id) ?? null) : null;
  });

  protected qty(r: StockRow): string {
    return r.stock ? qtyText(r.stock.qty) : '—';
  }

  protected min(r: StockRow): string {
    return r.stock?.min === null || r.stock?.min === undefined ? '' : qtyText(r.stock.min);
  }

  protected lastIn(r: StockRow): string {
    return daysAgo(r.stock?.lastInAt?.toDate?.() ?? null, this.t());
  }

  protected label(p: Produce): string {
    return produceName(p) + (p.unit ? ' ' + p.unit : '');
  }

  protected readonly name = produceName;

  protected openBrands(p: Produce, opener: HTMLElement): void {
    this.brandPicker()?.open(p, opener);
  }

  protected setBrandFilter(value: string | null): void {
    this.brandFilter.set(value);
    this.setPage(1);
  }

  protected readonly importText = computed(() => {
    const last = this.lastImport.value();
    return last ? importSpan(last, this.t(), this.i18n.language()) : '';
  });

  protected groupName(c: ProduceCategory | 'all'): string {
    return c === 'all' ? this.t().produce.all : this.t().produce.categories[c];
  }

  protected setSearch(value: string): void {
    this.search.set(value);
    this.setPage(1);
  }

  protected setCategory(value: ProduceCategory | 'all'): void {
    this.category.set(value);
    this.setPage(1);
  }

  protected toggleCheck(check: StockCheck): void {
    this.checkOn.update((c) => (c === check ? null : check));
    this.setPage(1);
  }

  protected setSort(value: string): void {
    if (!isStockSort(value)) return;
    this.sortBy.set(value);
    this.setPage(1);
  }

  protected clearFilters(): void {
    this.search.set('');
    this.category.set('all');
    this.checkOn.set(null);
    this.brandFilter.set(null);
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

  protected saved(text: () => string): void {
    this.notice.set({ tone: 'success', text });
  }

  private syncUrl(): void {
    void this.router.navigate([], {
      queryParams: {
        page: this.pageNumber() > 1 ? this.pageNumber() : null,
        size: this.pageSize() === DEFAULT_PAGE_SIZE ? null : this.pageSize(),
        sort: this.sortBy() === 'need' ? null : this.sortBy(),
        check: this.checkOn(),
        brand: this.brandFilter(),
      },
      replaceUrl: true,
    });
  }
}

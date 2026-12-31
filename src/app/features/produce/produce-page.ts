import {
  Component,
  type ElementRef,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import {
  LucideArrowUpDown,
  LucideCarrot,
  LucideHistory,
  LucideLoaderCircle,
  LucidePencil,
  LucidePlus,
  LucideReceiptText,
  LucideSearch,
  LucideSlidersHorizontal,
  LucideX,
} from '@lucide/angular';
import { type ErrorKey, errorKey } from '../../core/auth/auth-errors';
import { I18nService } from '../../core/i18n/i18n.service';
import {
  PRODUCE_CATEGORIES,
  PRODUCE_CHECKS,
  PRODUCE_SORTS,
  STALE_DAYS,
  type PriceFilter,
  type Produce,
  type ProduceCategory,
  type ProduceCheck,
  type ProduceSort,
  isProduceSort,
  matchesProduceSearch,
  meetsBrandFilter,
  produceName,
  splitNameNote,
  meetsCheck,
  meetsPriceFilter,
  priceAgeDays,
  produceSorter,
  sortKeepsGroups,
} from '../../core/produce/produce';
import { type ProduceChange, ProduceService } from '../../core/produce/produce.service';
import { AuthService } from '../../core/auth/auth.service';
import { BrandFilter } from '../../shared/produce/brand-filter';
import { BrandPicker } from '../../shared/produce/brand-picker';
import { BrandsButton } from '../../shared/produce/brands-button';
import { parsePrice, priceText } from '../../core/products/product';
import { UnsavedChanges } from '../../core/session/unsaved-changes.service';
import { FormAlert } from '../../shared/ui/form-alert';
import { type Notice, NoticeService } from '../../shared/ui/notice.service';
import {
  DEFAULT_PAGE_SIZE,
  Paginator,
  pageOf,
  pageSizeOf,
  pageSlice,
} from '../../shared/ui/paginator';
import { PriceHistoryDialog } from './price-history-dialog';
import { EmptyState } from '../../shared/ui/empty-state';
import { ListSkeleton } from '../../shared/ui/list-skeleton';

/** What the person typed in a row and has not saved yet. */
interface Draft {
  readonly price: string;
  readonly active: boolean;
}

/** A row of the table: a group title or an item. */
type Row =
  | { readonly kind: 'group'; readonly category: ProduceCategory; readonly unpriced: boolean }
  | { readonly kind: 'item'; readonly item: Produce };

/** The fresh produce with its prices, edited in place and saved all together. */
@Component({
  selector: 'app-produce-page',
  imports: [
    ListSkeleton,
    EmptyState,
    NgTemplateOutlet,
    RouterLink,
    LucideArrowUpDown,
    LucideCarrot,
    LucideHistory,
    LucideLoaderCircle,
    LucidePencil,
    LucidePlus,
    LucideReceiptText,
    LucideSearch,
    LucideSlidersHorizontal,
    LucideX,
    FormAlert,
    Paginator,
    PriceHistoryDialog,
    BrandFilter,
    BrandPicker,
    BrandsButton,
  ],
  templateUrl: './produce-page.html',
})
export class ProducePage {
  private readonly produce = inject(ProduceService);
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  protected readonly t = this.i18n.t;

  /** `?page=`, `?size=` and `?sort=` from the URL. */
  readonly page = input<string>();
  readonly size = input<string>();
  readonly sort = input<string>();
  /** `?brand=`: one brand, `-` for the items without one. */
  readonly brand = input<string>();

  private readonly live = this.produce.watchAll();
  protected readonly items = this.live.items;
  protected readonly loadFailed = this.live.error;

  protected readonly groupOptions: readonly (ProduceCategory | 'all')[] = [
    'all',
    ...PRODUCE_CATEGORIES,
  ];
  protected readonly search = signal('');
  protected readonly category = signal<ProduceCategory | 'all'>('all');
  protected readonly priceFilter = signal<PriceFilter>('all');
  protected readonly checks = signal<ReadonlySet<ProduceCheck>>(new Set());
  protected readonly brandFilter = linkedSignal<string | null>(() => this.brand() || null);
  protected readonly isAdmin = inject(AuthService).isAdmin;
  private readonly brandPicker = viewChild(BrandPicker);
  protected readonly sortBy = linkedSignal<ProduceSort>(() => {
    const sort = this.sort();
    return isProduceSort(sort) ? sort : 'priced';
  });

  protected readonly sorts = PRODUCE_SORTS;
  protected readonly priceFilters: readonly PriceFilter[] = ['all', 'priced', 'unpriced'];
  protected readonly checkOptions = PRODUCE_CHECKS;
  protected readonly staleDays = STALE_DAYS;

  /** Taken once: "this week" and "old" do not need to move while the page is open. */
  private readonly now = Date.now();

  /** How many items meet each quick filter, over the whole list. */
  protected readonly checkCounts = computed(() => {
    const all = this.items() ?? [];
    const counts = {} as Record<ProduceCheck, number>;
    for (const c of PRODUCE_CHECKS)
      counts[c] = all.filter((p) => meetsCheck(p, c, this.now)).length;
    return counts;
  });

  /** Filters on, besides the search and the group (the phone button shows the number). */
  protected readonly filtersOn = computed(
    () =>
      this.checks().size + (this.priceFilter() === 'all' ? 0 : 1) + (this.brandFilter() ? 1 : 0),
  );

  /** The phone's filter panel. */
  private readonly filterDialog = viewChild<ElementRef<HTMLDialogElement>>('filterDialog');

  /** The item whose price history is open. */
  protected readonly historyItem = signal<Produce | null>(null);

  protected readonly notice = signal<Notice | null>(inject(NoticeService).take());

  private readonly drafts = signal<ReadonlyMap<string, Draft>>(new Map());

  protected readonly pricedCount = computed(
    () => (this.items() ?? []).filter((p) => p.price !== null).length,
  );

  protected readonly shown = computed(() => {
    const cat = this.category();
    const price = this.priceFilter();
    const checks = [...this.checks()];
    return (this.items() ?? [])
      .filter(
        (p) =>
          (cat === 'all' || p.category === cat) &&
          meetsPriceFilter(p, price) &&
          meetsBrandFilter(p, this.brandFilter()) &&
          checks.every((c) => meetsCheck(p, c, this.now)) &&
          matchesProduceSearch(p, this.search()),
      )
      .sort(produceSorter(this.sortBy()));
  });

  protected readonly pageNumber = linkedSignal(() => pageOf(this.page()));
  protected readonly pageSize = linkedSignal(() => pageSizeOf(this.size()));

  /**
   * The items of the current page, with a group title before each group (repeated at the top
   * of a page that starts in the middle of a group). Drafts are kept by id, so typed prices
   * survive a page change and are all saved together.
   */
  protected readonly rows = computed(() => {
    const rows: Row[] = [];
    const groups = sortKeepsGroups(this.sortBy());
    // "Priced first" lists all priced items, then the unpriced ones: their groups say so.
    const split = this.sortBy() === 'priced';
    let last: string | null = null;
    for (const item of pageSlice(this.shown(), this.pageNumber(), this.pageSize())) {
      const unpriced = split && item.price === null;
      const key = `${item.category}-${unpriced}`;
      if (groups && key !== last) rows.push({ kind: 'group', category: item.category, unpriced });
      rows.push({ kind: 'item', item });
      last = key;
    }
    return rows;
  });

  /** Drafts that really change something, ready to save. */
  private readonly changes = computed(() => {
    const byId = new Map((this.items() ?? []).map((p) => [p.id, p]));
    const list: ProduceChange[] = [];
    for (const [id, draft] of this.drafts()) {
      const item = byId.get(id);
      const parsed = parsePrice(draft.price);
      if (!item || parsed === null) continue;
      const price = parsed > 0 ? parsed : null;
      if (price !== item.price || draft.active !== item.active) {
        list.push({ id, price, active: draft.active });
      }
    }
    return list;
  });

  /** Drafts whose price is not a number. */
  private readonly invalid = computed(
    () =>
      new Set([...this.drafts()].filter(([, d]) => parsePrice(d.price) === null).map(([id]) => id)),
  );

  protected readonly pending = computed(() => this.changes().length + this.invalid().size);

  protected readonly saving = signal(false);
  protected readonly showInvalid = signal(false);
  protected readonly error = signal<ErrorKey | null>(null);

  protected readonly seeding = signal(false);

  constructor() {
    inject(UnsavedChanges).watch(() => this.pending() > 0);
  }

  protected priceValue(p: Produce): string {
    return this.drafts().get(p.id)?.price ?? priceText(p.price ?? 0);
  }

  protected activeValue(p: Produce): boolean {
    return this.drafts().get(p.id)?.active ?? p.active;
  }

  protected isInvalid(p: Produce): boolean {
    return this.invalid().has(p.id);
  }

  private readonly changedIds = computed(() => new Set(this.changes().map((c) => c.id)));

  protected isChanged(p: Produce): boolean {
    return this.changedIds().has(p.id);
  }

  protected groupName(c: ProduceCategory | 'all'): string {
    return c === 'all' ? this.t().produce.all : this.t().produce.categories[c];
  }

  protected typePrice(p: Produce, price: string): void {
    this.edit(p, { price, active: this.activeValue(p) });
  }

  protected setActive(p: Produce, active: boolean): void {
    this.edit(p, { price: this.priceValue(p), active });
  }

  private edit(p: Produce, draft: Draft): void {
    this.notice.set(null);
    this.drafts.update((map) => new Map(map).set(p.id, draft));
  }

  /** Up or down against the price before the last change; null when it is not known. */
  protected direction(p: Produce): 'up' | 'down' | 'first' | null {
    if (p.price === null || p.previousPrice === undefined) return null;
    if (p.previousPrice === null) return 'first';
    return p.price > p.previousPrice ? 'up' : 'down';
  }

  protected isStale(p: Produce): boolean {
    return p.active && meetsCheck(p, 'stale', this.now);
  }

  protected ageDays(p: Produce): number {
    return priceAgeDays(p, this.now) ?? 0;
  }

  protected money(price: number | null | undefined): string {
    return price ? `$${priceText(price)}` : '';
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

  /** Items whose note is still typed inside the name, "Lettuce Iceberg (California)". */
  protected readonly notesInName = computed(() =>
    (this.items() ?? []).flatMap((p) => {
      const split = p.note ? null : splitNameNote(p.name);
      return split ? [{ id: p.id, ...split }] : [];
    }),
  );
  protected readonly movingNotes = signal(false);

  /** Takes those notes out of the names into their own field (administrators). */
  protected async moveNotes(): Promise<void> {
    const moves = this.notesInName();
    if (this.movingNotes() || !moves.length) return;
    this.movingNotes.set(true);
    this.error.set(null);
    try {
      await this.produce.moveNotes(moves);
    } catch (e) {
      this.error.set(errorKey(e));
      return;
    } finally {
      this.movingNotes.set(false);
    }
    const n = moves.length;
    this.notice.set({ tone: 'success', text: () => this.t().produce.notesMoved(n) });
  }

  protected openHistory(p: Produce): void {
    this.historyItem.set(p);
  }

  /** "hoy", or the day the price last changed. */
  protected changedOn(p: Produce): string {
    const date = p.priceUpdatedAt?.toDate?.();
    if (!date || p.price === null) return '';
    const now = new Date();
    if (date.toDateString() === now.toDateString()) return this.t().produce.today;
    return new Intl.DateTimeFormat(this.i18n.language(), { day: 'numeric', month: 'short' }).format(
      date,
    );
  }

  protected discard(): void {
    this.drafts.set(new Map());
    this.showInvalid.set(false);
    this.error.set(null);
  }

  protected async save(): Promise<void> {
    if (this.saving()) return;
    if (this.invalid().size) {
      this.showInvalid.set(true);
      return;
    }
    const changes = this.changes();
    if (!changes.length) {
      this.discard();
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    try {
      await this.produce.saveChanges(changes, this.items() ?? []);
    } catch (e) {
      this.error.set(errorKey(e));
      return;
    } finally {
      this.saving.set(false);
    }
    this.discard();
    const n = changes.length;
    this.notice.set({ tone: 'success', text: () => this.t().produce.saved(n) });
  }

  /** Loads the starting list (only offered while there is nothing yet). */
  protected async loadSeed(): Promise<void> {
    if (this.seeding()) return;
    this.seeding.set(true);
    this.error.set(null);
    try {
      const { PRODUCE_SEED } = await import('../../core/produce/produce-seed');
      await this.produce.seed(PRODUCE_SEED);
      const n = PRODUCE_SEED.length;
      this.notice.set({ tone: 'success', text: () => this.t().produce.seeded(n) });
    } catch (e) {
      this.error.set(errorKey(e));
    } finally {
      this.seeding.set(false);
    }
  }

  protected setSearch(value: string): void {
    this.search.set(value);
    this.setPage(1);
  }

  protected setCategory(value: ProduceCategory | 'all'): void {
    this.category.set(value);
    this.setPage(1);
  }

  protected setPriceFilter(value: PriceFilter): void {
    this.priceFilter.set(value);
    this.setPage(1);
  }

  protected toggleCheck(check: ProduceCheck): void {
    this.checks.update((set) => {
      const next = new Set(set);
      if (!next.delete(check)) next.add(check);
      return next;
    });
    this.setPage(1);
  }

  protected setSort(value: string): void {
    if (!isProduceSort(value)) return;
    this.sortBy.set(value);
    this.setPage(1);
  }

  /** Price filter and quick filters (the search and group stay). */
  protected clearChecks(): void {
    this.priceFilter.set('all');
    this.checks.set(new Set());
    this.brandFilter.set(null);
    this.setPage(1);
  }

  protected clearFilters(): void {
    this.search.set('');
    this.category.set('all');
    this.clearChecks();
  }

  protected openFilters(): void {
    this.filterDialog()?.nativeElement.showModal();
  }

  protected closeFilters(): void {
    this.filterDialog()?.nativeElement.close();
  }

  /** A click on the dialog itself (not its content) is a click on the backdrop. */
  protected onFilterDialogClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.closeFilters();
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
        sort: this.sortBy() === 'priced' ? null : this.sortBy(),
        brand: this.brandFilter(),
      },
      replaceUrl: true,
    });
  }
}

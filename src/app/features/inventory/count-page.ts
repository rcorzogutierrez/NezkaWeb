import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  LucideArrowLeft,
  LucideCheck,
  LucideCloudCheck,
  LucideLoaderCircle,
  LucidePlus,
  LucideSearch,
  LucideTag,
} from '@lucide/angular';
import { type ErrorKey, errorKey } from '../../core/auth/auth-errors';
import { AuthService } from '../../core/auth/auth.service';
import { todayIso } from '../../core/estimates/estimate';
import { I18nService } from '../../core/i18n/i18n.service';
import {
  type StockRow,
  parseQty,
  qtyText,
  stockRows,
  stockSorter,
} from '../../core/inventory/inventory';
import { InventoryService } from '../../core/inventory/inventory.service';
import {
  brandTotal,
  countDayLabel,
  isClosed,
  knownCounters,
} from '../../core/inventory/physical-count';
import {
  type CountChange,
  PhysicalCountService,
} from '../../core/inventory/physical-count.service';
import {
  type Produce,
  type ProduceCategory,
  matchesProduceSearch,
  produceName,
  sameBrand,
} from '../../core/produce/produce';
import { BrandPicker } from '../../shared/produce/brand-picker';
import { BrandsButton } from '../../shared/produce/brands-button';
import { ProduceService } from '../../core/produce/produce.service';
import { FormAlert } from '../../shared/ui/form-alert';
import { DEFAULT_PAGE_SIZE, Paginator, pageSlice } from '../../shared/ui/paginator';
import { QtyStepper } from './qty-stepper';

/** Wait after the last tap before saving, so a run of + taps is one write. */
const SAVE_DELAY_MS = 700;

type Filter = 'all' | 'notCounted' | 'counted';

type Row =
  | { readonly kind: 'group'; readonly category: ProduceCategory }
  | { readonly kind: 'item'; readonly row: StockRow; readonly brands: readonly string[] };

/** What is typed for one brand of an item: `id` alone for an item without brands. */
function brandKey(id: string, brand: string): string {
  return `${id}::${brand}`;
}

/**
 * The physical count of the day (`/inventory/count`): type the boxes in the warehouse without
 * seeing what the app says. It saves to the cloud as it is typed, so it can go on on another
 * phone; "Finish" opens the review, where the differences show.
 */
@Component({
  selector: 'app-count-page',
  imports: [
    RouterLink,
    LucideArrowLeft,
    LucideCheck,
    LucideCloudCheck,
    LucideLoaderCircle,
    LucidePlus,
    LucideSearch,
    LucideTag,
    FormAlert,
    QtyStepper,
    Paginator,
    BrandPicker,
    BrandsButton,
  ],
  templateUrl: './count-page.html',
})
export class CountPage {
  private readonly counts = inject(PhysicalCountService);
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  protected readonly t = this.i18n.t;

  private readonly produce = inject(ProduceService).watchAll();
  private readonly live = inject(InventoryService).watchStock();
  private readonly history = this.counts.watch();
  protected readonly loadFailed = computed(
    () => this.produce.error() || this.live.error() || this.history.error(),
  );
  protected readonly loading = computed(
    () =>
      !this.loadFailed() && (!this.produce.items() || !this.live.stock() || !this.history.counts()),
  );

  protected readonly day = todayIso();
  protected readonly dayLabel = computed(() => countDayLabel(this.day, this.i18n.language()));
  /** Today's count, once started. */
  protected readonly count = computed(
    () => this.history.counts()?.find((c) => c.day === this.day) ?? null,
  );
  protected readonly closed = computed(() => {
    const c = this.count();
    return !!c && isClosed(c);
  });
  protected readonly counters = computed(() => knownCounters(this.history.counts() ?? []));

  /** Who counts: today's count's, or the signed-in person's name to start. */
  private readonly user = inject(AuthService).user;
  protected readonly who = linkedSignal(() => this.count()?.countedBy ?? this.user()?.name ?? '');
  protected readonly whoMissing = signal(false);

  protected readonly search = signal('');
  protected readonly filter = signal<Filter>('notCounted');
  protected readonly filters: readonly Filter[] = ['all', 'notCounted', 'counted'];

  /** What was typed here, by item id, over what the cloud has. */
  private readonly edits = signal<Readonly<Record<string, string>>>({});
  /** Items typed and not saved yet. */
  private pending = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  protected readonly saving = signal(false);
  protected readonly saveFailed = signal(false);
  protected readonly starting = signal(false);
  protected readonly finishing = signal(false);
  protected readonly error = signal<ErrorKey | null>(null);
  protected readonly showInvalid = signal(false);

  private readonly all = computed(() =>
    stockRows(this.produce.items() ?? [], this.live.stock() ?? new Map())
      .filter((r) => r.item.active || r.stock)
      .sort(stockSorter('group')),
  );

  private readonly brandPicker = viewChild(BrandPicker);

  /** The brands an item is counted by: its own, and any already counted today. */
  protected brandsOf(item: Produce): readonly string[] {
    const list = [...item.brands];
    for (const b of this.count()?.brandCounts.get(item.id)?.keys() ?? []) {
      if (!list.some((x) => sameBrand(x, b))) list.push(b);
    }
    return list;
  }

  private saved(id: string, brand?: string): number | undefined {
    const count = this.count();
    if (brand === undefined) return count?.counts.get(id);
    const brands = count?.brandCounts.get(id);
    if (!brands) return undefined;
    for (const [b, n] of brands) if (sameBrand(b, brand)) return n;
    return undefined;
  }

  protected value(id: string, brand?: string): string {
    const typed = this.edits()[brand === undefined ? id : brandKey(id, brand)];
    if (typed !== undefined) return typed;
    const saved = this.saved(id, brand);
    return saved === undefined ? '' : qtyText(saved);
  }

  private countedNumber(id: string, brand?: string): number | null {
    const n = parseQty(this.value(id, brand));
    return n === null || Number.isNaN(n) || n < 0 ? null : n;
  }

  /** Boxes counted of an item: the sum of its brands, or what was typed. Null: not counted. */
  protected total(item: Produce): number | null {
    const brands = this.brandsOf(item);
    if (!brands.length) return this.countedNumber(item.id);
    const sum = brandTotal(new Map(brands.map((b) => [b, this.countedNumber(item.id, b)])));
    // Counted whole before it had brands: that count stands until a brand is counted.
    return sum ?? this.saved(item.id) ?? null;
  }

  protected totalText(item: Produce): string {
    const n = this.total(item);
    return n === null ? '—' : qtyText(n);
  }

  protected readonly progress = computed(() => {
    const rows = this.all();
    return {
      counted: rows.filter((r) => this.total(r.item) !== null).length,
      total: rows.length,
    };
  });

  private readonly invalid = computed(() =>
    Object.values(this.edits()).some((text) => {
      const n = parseQty(text);
      return n !== null && (Number.isNaN(n) || n < 0);
    }),
  );

  protected readonly shown = computed(() => {
    const f = this.filter();
    return this.all().filter((r) => {
      if (!matchesProduceSearch(r.item, this.search())) return false;
      const counted = this.total(r.item) !== null;
      if (f === 'notCounted') return !counted;
      if (f === 'counted') return counted;
      return true;
    });
  });

  /** Back to page 1 when the search or the filter changes (not while typing counts). */
  protected readonly pageNumber = linkedSignal({
    source: () => [this.search(), this.filter()] as const,
    computation: () => 1,
  });
  protected readonly pageSize = signal<number>(DEFAULT_PAGE_SIZE);

  /**
   * The page as it was when the filter last changed: an item counted under "Not counted" stays
   * in view until the filter or page changes, so it does not jump away under the finger.
   */
  private readonly pageItems = linkedSignal({
    source: () =>
      [this.pageNumber(), this.pageSize(), this.filter(), this.search(), this.all()] as const,
    computation: () => pageSlice(this.shown(), this.pageNumber(), this.pageSize()),
  });

  protected readonly rows = computed(() => {
    const rows: Row[] = [];
    let last: ProduceCategory | null = null;
    for (const row of this.pageItems()) {
      if (row.item.category !== last) rows.push({ kind: 'group', category: row.item.category });
      rows.push({ kind: 'item', row, brands: this.brandsOf(row.item) });
      last = row.item.category;
    }
    return rows;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => void this.flush());
    // Drops what was typed here once the cloud has the same, so another phone's later change shows.
    effect(() => {
      if (!this.count()) return;
      const edits = this.edits();
      const keep: Record<string, string> = {};
      let changed = false;
      for (const [key, text] of Object.entries(edits)) {
        const [id, brand] = key.split('::') as [string, string | undefined];
        const n = parseQty(text);
        const saved = this.saved(id, brand);
        const same = n === null ? saved === undefined : saved === n;
        if (same && !this.pending.has(id)) changed = true;
        else keep[key] = text;
      }
      if (changed) this.edits.set(keep);
    });
  }

  protected label(r: StockRow): string {
    return produceName(r.item) + (r.item.unit ? ' ' + r.item.unit : '');
  }

  protected readonly name = produceName;

  protected openBrands(item: Produce, opener: HTMLElement): void {
    this.brandPicker()?.open(item, opener);
  }

  protected async start(): Promise<void> {
    const who = this.who().trim();
    if (!who) {
      this.whoMissing.set(true);
      return;
    }
    if (this.starting()) return;
    this.starting.set(true);
    this.error.set(null);
    try {
      await this.counts.start(this.day, who);
    } catch (e) {
      this.error.set(errorKey(e));
    } finally {
      this.starting.set(false);
    }
  }

  /** Saves a new name for who counts, once the field is left. */
  protected async saveWho(): Promise<void> {
    const who = this.who().trim();
    this.whoMissing.set(!who);
    const count = this.count();
    if (!who || !count || who === count.countedBy) return;
    this.saving.set(true);
    try {
      await this.counts.saveCounts(this.day, new Map(), who);
      this.saveFailed.set(false);
    } catch {
      this.saveFailed.set(true);
    } finally {
      this.saving.set(false);
    }
  }

  protected setCount(id: string, text: string, brand?: string): void {
    this.showInvalid.set(false);
    this.edits.update((e) => ({ ...e, [brand === undefined ? id : brandKey(id, brand)]: text }));
    const n = parseQty(text);
    if (n !== null && (Number.isNaN(n) || n < 0)) return;
    this.pending.add(id);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
  }

  /** What to save of one item: its boxes, and each brand's when it is counted by brand. */
  private changeOf(id: string): CountChange | null {
    const item = this.produce.items()?.find((p) => p.id === id);
    if (!item) return null;
    const brands = this.brandsOf(item);
    if (!brands.length) return { total: this.countedNumber(id) };
    const counted: Record<string, number> = {};
    for (const b of brands) {
      const n = this.countedNumber(id, b);
      if (n !== null) counted[b] = n;
    }
    const total = brandTotal(new Map(Object.entries(counted)));
    return { total, brands: total === null ? null : counted };
  }

  /** Writes what is pending; on failure it stays pending and is tried with the next change. */
  private async flush(): Promise<boolean> {
    clearTimeout(this.timer);
    if (!this.pending.size || !this.count() || this.closed()) return true;
    const ids = this.pending;
    this.pending = new Set();
    const batch = new Map<string, CountChange>();
    for (const id of ids) {
      const change = this.changeOf(id);
      if (change) batch.set(id, change);
    }
    this.saving.set(true);
    try {
      await this.counts.saveCounts(this.day, batch);
      this.saveFailed.set(false);
      return true;
    } catch {
      for (const id of ids) this.pending.add(id);
      this.saveFailed.set(true);
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  protected async finish(): Promise<void> {
    if (this.finishing()) return;
    if (this.invalid()) {
      this.showInvalid.set(true);
      return;
    }
    if (!this.who().trim()) {
      this.whoMissing.set(true);
      return;
    }
    this.finishing.set(true);
    this.error.set(null);
    try {
      if (!(await this.flush())) return;
      await this.saveWho();
      await this.counts.finish(this.day);
      await this.router.navigate(['/inventory/counts', this.day]);
    } catch (e) {
      this.error.set(errorKey(e));
    } finally {
      this.finishing.set(false);
    }
  }
}

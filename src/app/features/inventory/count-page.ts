import { Component, computed, effect, inject, linkedSignal, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { LucideArrowLeft, LucideCheck, LucideLoaderCircle, LucideSearch } from '@lucide/angular';
import { type ErrorKey, errorKey } from '../../core/auth/auth-errors';
import { I18nService } from '../../core/i18n/i18n.service';
import {
  COUNT_REASONS,
  type CountReason,
  type StockRow,
  parseQty,
  qtyText,
  roundQty,
  stockRows,
  stockSorter,
} from '../../core/inventory/inventory';
import { InventoryService } from '../../core/inventory/inventory.service';
import { type ProduceCategory, matchesProduceSearch } from '../../core/produce/produce';
import { ProduceService } from '../../core/produce/produce.service';
import { FormAlert } from '../../shared/ui/form-alert';
import { NoticeService } from '../../shared/ui/notice.service';
import { DEFAULT_PAGE_SIZE, Paginator, pageSlice } from '../../shared/ui/paginator';
import { QtyStepper } from './qty-stepper';
import { signedQty } from './inventory-text';

/** Where a count in progress is kept, so it can be finished later on the same device. */
const DRAFT_KEY = 'nezka.inventoryCount';

interface Draft {
  readonly counts: Readonly<Record<string, string>>;
  readonly reasons: Readonly<Record<string, CountReason>>;
}

function loadDraft(): Draft {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as Partial<Draft> | null;
    return { counts: { ...raw?.counts }, reasons: { ...raw?.reasons } };
  } catch {
    return { counts: {}, reasons: {} };
  }
}

type Filter = 'all' | 'notCounted' | 'diff';

type Row =
  | { readonly kind: 'group'; readonly category: ProduceCategory }
  | { readonly kind: 'item'; readonly row: StockRow };

/**
 * A physical count (`/inventory/count`): type what is in the warehouse, see the difference with
 * the app, and correct it. Kept on the device while in progress.
 */
@Component({
  selector: 'app-count-page',
  imports: [
    RouterLink,
    LucideArrowLeft,
    LucideCheck,
    LucideLoaderCircle,
    LucideSearch,
    FormAlert,
    QtyStepper,
    Paginator,
  ],
  templateUrl: './count-page.html',
})
export class CountPage {
  private readonly inventory = inject(InventoryService);
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  private readonly notices = inject(NoticeService);
  protected readonly t = this.i18n.t;

  private readonly produce = inject(ProduceService).watchAll();
  private readonly live = this.inventory.watchStock();
  protected readonly loadFailed = computed(() => this.produce.error() || this.live.error());

  private readonly draft = loadDraft();
  protected readonly counts = signal<Readonly<Record<string, string>>>(this.draft.counts);
  protected readonly reasons = signal<Readonly<Record<string, CountReason>>>(this.draft.reasons);
  protected readonly hadDraft = Object.keys(this.draft.counts).length > 0;

  protected readonly search = signal('');
  protected readonly filter = signal<Filter>('all');
  protected readonly filters: readonly Filter[] = ['all', 'notCounted', 'diff'];
  protected readonly reasonOptions = COUNT_REASONS;

  protected readonly saving = signal(false);
  protected readonly error = signal<ErrorKey | null>(null);
  protected readonly savedHalf = signal(false);
  protected readonly showInvalid = signal(false);

  private readonly all = computed(() =>
    stockRows(this.produce.items() ?? [], this.live.stock() ?? new Map()).filter(
      (r) => r.item.active || r.stock,
    ),
  );

  protected readonly loading = computed(
    () => !this.loadFailed() && (!this.produce.items() || !this.live.stock()),
  );

  /** Boxes typed for an item: null when not typed, NaN when not a number. */
  private counted(id: string): number | null {
    return parseQty(this.counts()[id] ?? '');
  }

  protected diff(r: StockRow): number | null {
    const n = this.counted(r.item.id);
    if (n === null || Number.isNaN(n) || n < 0) return null;
    return roundQty(n - (r.stock?.qty ?? 0));
  }

  /** Never counted: what is counted now is its starting stock, not a difference. */
  protected initial(r: StockRow): boolean {
    return !r.stock?.countedAt;
  }

  /** Nothing has been counted yet: this count loads the starting stock. */
  protected readonly firstCount = computed(() => this.all().every((r) => this.initial(r)));

  protected readonly stats = computed(() => {
    let counted = 0;
    let missing = 0;
    let extra = 0;
    let diffs = 0;
    let initial = 0;
    for (const r of this.all()) {
      const d = this.diff(r);
      if (d === null) continue;
      counted++;
      if (this.initial(r)) {
        initial += this.counted(r.item.id) ?? 0;
        continue;
      }
      if (d < 0) missing += d;
      if (d > 0) extra += d;
      if (d !== 0) diffs++;
    }
    return {
      counted,
      total: this.all().length,
      missing: roundQty(missing),
      extra: roundQty(extra),
      diffs,
      initial: roundQty(initial),
    };
  });

  private readonly invalid = computed(
    () =>
      Object.entries(this.counts()).filter(([, v]) => {
        const n = parseQty(v);
        return n !== null && (Number.isNaN(n) || n < 0);
      }).length,
  );

  /** Items that pass the search and filter, in group order. */
  protected readonly shown = computed(() => {
    const f = this.filter();
    return this.all()
      .filter((r) => {
        if (!matchesProduceSearch(r.item, this.search())) return false;
        const d = this.diff(r);
        if (f === 'notCounted') return d === null;
        if (f === 'diff') return d !== null && d !== 0 && !this.initial(r);
        return true;
      })
      .sort(stockSorter('group'));
  });

  /** Back to page 1 when the search or the filter changes (not while typing counts). */
  protected readonly pageNumber = linkedSignal({
    source: () => [this.search(), this.filter()] as const,
    computation: () => 1,
  });
  protected readonly pageSize = signal<number>(DEFAULT_PAGE_SIZE);

  protected readonly rows = computed(() => {
    const rows: Row[] = [];
    let last: ProduceCategory | null = null;
    for (const row of pageSlice(this.shown(), this.pageNumber(), this.pageSize())) {
      if (row.item.category !== last) rows.push({ kind: 'group', category: row.item.category });
      rows.push({ kind: 'item', row });
      last = row.item.category;
    }
    return rows;
  });

  constructor() {
    // Keeps the count on the device as it is typed.
    effect(() => {
      const draft: Draft = { counts: this.counts(), reasons: this.reasons() };
      try {
        if (Object.keys(draft.counts).length)
          localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
        else localStorage.removeItem(DRAFT_KEY);
      } catch {
        // Private mode or full storage: the count still works, it is just not kept.
      }
    });
  }

  protected value(id: string): string {
    return this.counts()[id] ?? '';
  }

  protected setCount(id: string, value: string): void {
    this.savedHalf.set(false);
    this.counts.update((c) => {
      const next = { ...c };
      if (value.trim()) next[id] = value;
      else delete next[id];
      return next;
    });
  }

  protected reason(id: string): CountReason {
    return this.reasons()[id] ?? 'count';
  }

  protected setReason(id: string, value: string): void {
    if (!(COUNT_REASONS as readonly string[]).includes(value)) return;
    this.reasons.update((r) => ({ ...r, [id]: value as CountReason }));
  }

  protected app(r: StockRow): string {
    return qtyText(r.stock?.qty ?? 0);
  }

  protected signed(n: number): string {
    return signedQty(n);
  }

  protected abs(n: number): string {
    return qtyText(Math.abs(n));
  }

  protected label(r: StockRow): string {
    return r.item.name + (r.item.unit ? ' ' + r.item.unit : '');
  }

  protected saveHalf(): void {
    this.savedHalf.set(true);
  }

  protected discard(): void {
    this.counts.set({});
    this.reasons.set({});
    this.savedHalf.set(false);
  }

  protected async finish(): Promise<void> {
    if (this.saving()) return;
    if (this.invalid()) {
      this.showInvalid.set(true);
      return;
    }
    // Items counted for the first time are saved even when they match, so the next count
    // compares with them.
    const lines = this.all()
      .filter((r) => this.diff(r) !== null && (this.diff(r) !== 0 || this.initial(r)))
      .map((r) => ({
        item: r.item,
        counted: this.counted(r.item.id) ?? 0,
        reason:
          (this.diff(r) ?? 0) < 0 && !this.initial(r) ? this.reason(r.item.id) : ('count' as const),
        note: this.initial(r) ? this.t().inventory.initialNote : undefined,
      }));
    const fixed = this.all().filter((r) => (this.diff(r) ?? 0) !== 0).length;
    this.saving.set(true);
    this.error.set(null);
    try {
      if (lines.length) await this.inventory.count(lines, this.t().inventory.countNote);
      const counted = this.stats().counted;
      this.discard();
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {
        // Nothing kept to remove.
      }
      this.notices.show({
        tone: 'success',
        text: () => this.t().inventory.countDone(counted, fixed),
      });
      await this.router.navigateByUrl('/inventory');
    } catch (e) {
      this.error.set(errorKey(e));
    } finally {
      this.saving.set(false);
    }
  }
}

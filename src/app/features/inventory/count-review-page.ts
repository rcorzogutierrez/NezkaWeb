import {
  Component,
  DOCUMENT,
  computed,
  inject,
  input,
  linkedSignal,
  resource,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  LucideArrowLeft,
  LucideCheck,
  LucideInfo,
  LucideLoaderCircle,
  LucidePrinter,
} from '@lucide/angular';
import { type ErrorKey, errorKey } from '../../core/auth/auth-errors';
import { todayIso } from '../../core/estimates/estimate';
import { I18nService } from '../../core/i18n/i18n.service';
import {
  COUNT_REASONS,
  type CountReason,
  qtyText,
  roundQty,
  stockRows,
  stockSorter,
} from '../../core/inventory/inventory';
import type { CountLine } from '../../core/inventory/inventory.service';
import { InventoryService } from '../../core/inventory/inventory.service';
import {
  type BrandCount,
  type CountedLine,
  countDayLabel,
  countSummary,
  isClosed,
  reviewLines,
} from '../../core/inventory/physical-count';
import { PhysicalCountService } from '../../core/inventory/physical-count.service';
import { PdfService } from '../../core/pdf/pdf.service';
import { countResultFileName } from '../../core/pdf/count-sheet';
import {
  PRODUCE_CATEGORIES,
  type Produce,
  type ProduceCategory,
  produceName,
} from '../../core/produce/produce';
import { ProduceService } from '../../core/produce/produce.service';
import { FormAlert } from '../../shared/ui/form-alert';
import { NoticeService } from '../../shared/ui/notice.service';
import { DEFAULT_PAGE_SIZE, Paginator, pageSlice } from '../../shared/ui/paginator';
import { CountStatusBadge } from './count-status';

type Filter = 'diff' | 'same' | 'notCounted' | 'all';

/** One line on screen, from the live stock (review) or from what the count kept (closed). */
export interface ReviewItem {
  readonly id: string;
  readonly name: string;
  readonly unit: string;
  readonly category: ProduceCategory;
  readonly counted: number | null;
  readonly app: number;
  readonly diff: number | null;
  readonly initial: boolean;
  readonly reason: CountReason;
  /** Boxes of each brand, when it was counted by brand. */
  readonly brands: readonly BrandCount[];
  /** The item itself, to adjust it; null on a closed count. */
  readonly item: Produce | null;
}

type Row =
  | { readonly kind: 'group'; readonly category: ProduceCategory }
  | { readonly kind: 'item'; readonly line: ReviewItem };

/**
 * One day's count (`/inventory/counts/:day`). While it is open: what was counted next to what
 * the app says, the reason for what is short, and "Adjust inventory" or "Keep without
 * adjusting". Once closed: what it found, who closed it and when.
 */
@Component({
  selector: 'app-count-review-page',
  imports: [
    RouterLink,
    LucideArrowLeft,
    LucideCheck,
    LucideInfo,
    LucideLoaderCircle,
    LucidePrinter,
    FormAlert,
    Paginator,
    CountStatusBadge,
  ],
  templateUrl: './count-review-page.html',
})
export class CountReviewPage {
  private readonly counts = inject(PhysicalCountService);
  private readonly inventory = inject(InventoryService);
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  private readonly notices = inject(NoticeService);
  private readonly pdf = inject(PdfService);
  private readonly document = inject(DOCUMENT);
  protected readonly t = this.i18n.t;

  /** `:day` from the URL. */
  readonly day = input.required<string>();

  private readonly produce = inject(ProduceService).watchAll();
  private readonly live = this.inventory.watchStock();
  private readonly history = this.counts.watch();
  protected readonly lastImport = resource({ loader: () => this.inventory.lastImport() });

  protected readonly loadFailed = computed(
    () => this.produce.error() || this.live.error() || this.history.error(),
  );
  protected readonly loading = computed(
    () =>
      !this.loadFailed() && (!this.produce.items() || !this.live.stock() || !this.history.counts()),
  );

  protected readonly count = computed(
    () => this.history.counts()?.find((c) => c.day === this.day()) ?? null,
  );
  protected readonly closed = computed(() => {
    const c = this.count();
    return !!c && isClosed(c);
  });
  protected readonly isToday = computed(() => this.day() === todayIso());
  protected readonly dayLabel = computed(() => countDayLabel(this.day(), this.i18n.language()));

  private readonly reasons = signal<Readonly<Record<string, CountReason>>>({});
  protected readonly reasonOptions = COUNT_REASONS;

  protected readonly items = computed<readonly ReviewItem[]>(() => {
    const count = this.count();
    if (!count) return [];
    if (isClosed(count)) {
      return [...count.lines]
        .sort(
          (a, b) =>
            PRODUCE_CATEGORIES.indexOf(a.category) - PRODUCE_CATEGORIES.indexOf(b.category) ||
            a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }),
        )
        .map((l) => ({
          ...l,
          diff: roundQty(l.counted - l.app),
          item: null,
        }));
    }
    const rows = stockRows(this.produce.items() ?? [], this.live.stock() ?? new Map())
      .filter((r) => r.item.active || r.stock || count.counts.has(r.item.id))
      .sort(stockSorter('group'));
    return reviewLines(rows, count.counts).map((l) => ({
      id: l.row.item.id,
      name: produceName(l.row.item),
      unit: l.row.item.unit,
      category: l.row.item.category,
      counted: l.counted,
      app: l.app,
      diff: l.diff,
      initial: l.initial,
      reason: this.reasons()[l.row.item.id] ?? 'count',
      brands: [...(count.brandCounts.get(l.row.item.id) ?? [])].map(([brand, counted]) => ({
        brand,
        counted,
      })),
      item: l.row.item,
    }));
  });

  protected readonly summary = computed(() => countSummary(this.items()));
  protected readonly anyInitial = computed(() =>
    this.items().some((l) => l.initial && l.counted !== null),
  );

  protected readonly filter = signal<Filter>('diff');
  protected readonly filters = computed<readonly Filter[]>(() =>
    this.closed() ? ['diff', 'same', 'all'] : ['diff', 'same', 'notCounted', 'all'],
  );

  private meets(l: ReviewItem, f: Filter): boolean {
    switch (f) {
      case 'diff':
        return l.diff !== null && l.diff !== 0 && !l.initial;
      case 'same':
        return l.counted !== null && (l.diff === 0 || l.initial);
      case 'notCounted':
        return l.counted === null;
      case 'all':
        return true;
    }
  }

  protected filterCount(f: Filter): number {
    return this.items().filter((l) => this.meets(l, f)).length;
  }

  protected readonly shown = computed(() =>
    this.items().filter((l) => this.meets(l, this.filter())),
  );

  protected readonly pageNumber = linkedSignal({
    source: () => this.filter(),
    computation: () => 1,
  });
  protected readonly pageSize = signal<number>(DEFAULT_PAGE_SIZE);

  protected readonly rows = computed(() => {
    const rows: Row[] = [];
    let last: ProduceCategory | null = null;
    for (const line of pageSlice(this.shown(), this.pageNumber(), this.pageSize())) {
      if (line.category !== last) rows.push({ kind: 'group', category: line.category });
      rows.push({ kind: 'item', line });
      last = line.category;
    }
    return rows;
  });

  /** "QuickBooks sales imported through Dec 29": sales not imported yet look short. */
  protected readonly salesNote = computed(() => {
    if (this.lastImport.isLoading()) return '';
    const last = this.lastImport.value();
    if (!last?.to) return this.t().inventory.noSalesYet;
    return this.t().inventory.salesThrough(countDayLabel(last.to, this.i18n.language()));
  });

  protected readonly closedMeta = computed(() => {
    const c = this.count();
    if (!c || !isClosed(c)) return '';
    const when = c.closedAt
      ? new Intl.DateTimeFormat(this.i18n.language() === 'es' ? 'es' : 'en-US', {
          day: 'numeric',
          month: 'short',
          hour: 'numeric',
          minute: '2-digit',
        }).format(c.closedAt.toDate())
      : '';
    return this.t().inventory.closedMeta(
      c.status === 'adjusted' ? 'adjusted' : 'saved',
      c.closedByName,
      when,
    );
  });

  protected readonly busy = signal<'adjust' | 'keep' | null>(null);
  protected readonly printing = signal(false);
  protected readonly error = signal<ErrorKey | null>(null);
  protected readonly printFailed = signal(false);

  protected qty(n: number): string {
    return qtyText(n);
  }

  protected abs(n: number): string {
    return qtyText(Math.abs(n));
  }

  /** "Chiquita 10 · Del Monte 5". */
  protected brandSplit(l: ReviewItem): string {
    return l.brands.map((b) => `${b.brand} ${qtyText(b.counted)}`).join(' · ');
  }

  protected label(l: ReviewItem): string {
    return l.name + (l.unit ? ' ' + l.unit : '');
  }

  protected setReason(id: string, value: string): void {
    if (!(COUNT_REASONS as readonly string[]).includes(value)) return;
    this.reasons.update((r) => ({ ...r, [id]: value as CountReason }));
  }

  /** Adjusts the stock to what was counted, or only keeps the count. */
  protected async close(adjust: boolean): Promise<void> {
    const count = this.count();
    if (!count || this.busy() || isClosed(count)) return;
    const counted = this.items().filter((l) => l.counted !== null && l.item);
    const lines: CountedLine[] = counted.map((l) => ({
      id: l.id,
      name: l.name,
      unit: l.unit,
      category: l.category,
      counted: l.counted!,
      app: l.app,
      reason: (l.diff ?? 0) < 0 && !l.initial ? l.reason : 'count',
      initial: l.initial,
      brands: l.brands,
    }));
    // A first count is saved even when it matches, so the next count compares with it.
    const toAdjust: CountLine[] = counted
      .filter((l) => l.diff !== 0 || l.initial)
      .map((l) => ({
        item: l.item!,
        counted: l.counted!,
        reason: (l.diff ?? 0) < 0 && !l.initial ? l.reason : 'count',
        note: l.initial ? this.t().inventory.initialNote : undefined,
      }));
    const changed = counted.filter((l) => l.diff !== 0).length;
    this.busy.set(adjust ? 'adjust' : 'keep');
    this.error.set(null);
    try {
      await this.counts.close(
        count,
        lines,
        toAdjust,
        adjust,
        this.t().inventory.countNote(this.dayLabel(), count.countedBy),
      );
      this.notices.show({
        tone: 'success',
        text: () =>
          adjust ? this.t().inventory.adjustedNotice(changed) : this.t().inventory.savedNotice,
      });
      await this.router.navigateByUrl('/inventory/counts');
    } catch (e) {
      this.error.set(errorKey(e));
    } finally {
      this.busy.set(null);
    }
  }

  /** The count on paper: what was counted, what the app says, and the difference. */
  protected async print(): Promise<void> {
    const count = this.count();
    if (!count || this.printing()) return;
    const tab = this.document.defaultView?.open('', '_blank') ?? null;
    this.printing.set(true);
    this.printFailed.set(false);
    try {
      const blob = await this.pdf.countResult({
        day: count.day,
        countedBy: count.countedBy,
        status: count.status,
        closedByName: count.closedByName,
        closedAt: count.closedAt?.toDate() ?? null,
        salesThrough: this.lastImport.value()?.to ?? '',
        lines: this.items()
          .filter((l) => l.counted !== null)
          .map((l) => ({ ...l, group: l.item?.name ?? '' })),
        total: this.items().length,
      });
      this.pdf.open(
        new File([blob], countResultFileName(count.day), { type: 'application/pdf' }),
        tab,
      );
    } catch {
      tab?.close();
      this.printFailed.set(true);
    } finally {
      this.printing.set(false);
    }
  }
}

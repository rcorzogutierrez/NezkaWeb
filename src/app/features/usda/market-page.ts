import { Component, computed, inject, input, linkedSignal, resource, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  LucideExternalLink,
  LucideLink,
  LucideLoaderCircle,
  LucideRefreshCw,
  LucideSearch,
  LucideTrendingUp,
  LucideX,
} from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';
import type { Produce } from '../../core/produce/produce';
import { ProduceService } from '../../core/produce/produce.service';
import { priceText } from '../../core/products/product';
import {
  USDA_GROUPS,
  type UsdaGroup,
  type UsdaLine,
  type UsdaQuote,
  lineDetail,
  matchesUsdaSearch,
  midSeries,
  quoteOf,
} from '../../core/usda/usda';
import { UsdaService } from '../../core/usda/usda.service';
import { FormAlert } from '../../shared/ui/form-alert';
import type { Notice } from '../../shared/ui/notice.service';
import {
  DEFAULT_PAGE_SIZE,
  Paginator,
  pageOf,
  pageSizeOf,
  pageSlice,
} from '../../shared/ui/paginator';
import { MarketLineDialog } from './market-line-dialog';
import { Sparkline } from './sparkline';
import { EmptyState } from '../../shared/ui/empty-state';
import { ListSkeleton } from '../../shared/ui/list-skeleton';

type PairFilter = 'all' | 'paired' | 'unpaired';

/** A row of the list, with what the template needs worked out once. */
interface Row {
  readonly line: UsdaLine;
  readonly detail: string;
  readonly quote: UsdaQuote | null;
  readonly series: readonly (number | null)[];
  /** Day-over-day change: the colour of the price box. */
  readonly trend: 'up' | 'down' | 'flat';
  /** First to last day of the series: the colour of the small chart. */
  readonly longTrend: 'up' | 'down' | 'flat';
  readonly mine: readonly Produce[];
}

/** USDA Miami terminal market prices, like a stock list, paired with Rafa's produce. */
@Component({
  selector: 'app-market-page',
  imports: [
    ListSkeleton,
    EmptyState,
    LucideExternalLink,
    LucideLink,
    LucideLoaderCircle,
    LucideRefreshCw,
    LucideSearch,
    LucideTrendingUp,
    LucideX,
    FormAlert,
    Paginator,
    Sparkline,
    MarketLineDialog,
  ],
  templateUrl: './market-page.html',
})
export class MarketPage {
  private readonly usda = inject(UsdaService);
  private readonly produce = inject(ProduceService);
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  protected readonly t = this.i18n.t;

  /** `?page=` and `?size=` from the URL. */
  readonly page = input<string>();
  readonly size = input<string>();

  /** The next load skips the copy kept in the browser ("Actualizar"). */
  private fresh = false;
  protected readonly market = resource({
    loader: () => {
      const fresh = this.fresh;
      this.fresh = false;
      return this.usda.market(fresh);
    },
  });
  private readonly items = this.produce.watchAll().items;

  protected readonly groups: readonly (UsdaGroup | 'all')[] = ['all', ...USDA_GROUPS];
  protected readonly pairFilters: readonly PairFilter[] = ['all', 'paired', 'unpaired'];
  protected readonly search = signal('');
  protected readonly group = signal<UsdaGroup | 'all'>('all');
  protected readonly pairFilter = signal<PairFilter>('all');
  protected readonly pageNumber = linkedSignal(() => pageOf(this.page()));
  protected readonly pageSize = linkedSignal(() => pageSizeOf(this.size()));
  protected readonly open = signal<UsdaLine | null>(null);
  protected readonly notice = signal<Notice | null>(null);

  protected readonly sourceUrl = 'https://mymarketnews.ams.usda.gov/viewReport/2310';

  /** Produce items by the USDA line they are paired with. */
  private readonly byKey = computed(() => {
    const map = new Map<string, Produce[]>();
    for (const p of this.items() ?? []) {
      if (!p.usdaKey) continue;
      map.set(p.usdaKey, [...(map.get(p.usdaKey) ?? []), p]);
    }
    return map;
  });

  /** Every line, the ones paired with my products first (each part keeps the report's order). */
  private readonly rows = computed<readonly Row[]>(() => {
    const byKey = this.byKey();
    const rows = (this.market.value()?.lines ?? []).map((line): Row => {
      const quote = quoteOf(line);
      const change = quote?.change ?? 0;
      const series = midSeries(line);
      const known = series.filter((v): v is number => v !== null);
      const span = (known.at(-1) ?? 0) - (known[0] ?? 0);
      return {
        line,
        detail: lineDetail(line),
        quote,
        series,
        trend: change > 0 ? 'up' : change < 0 ? 'down' : 'flat',
        longTrend: span > 0 ? 'up' : span < 0 ? 'down' : 'flat',
        mine: byKey.get(line.key) ?? [],
      };
    });
    return [...rows.filter((r) => r.mine.length), ...rows.filter((r) => !r.mine.length)];
  });

  /** Rows of the group and search, before the paired filter (for its counts). */
  private readonly searched = computed(() => {
    const group = this.group();
    const search = this.search();
    return this.rows().filter(
      (r) => (group === 'all' || r.line.group === group) && matchesUsdaSearch(r.line, search),
    );
  });

  protected readonly pairCounts = computed(() => {
    const list = this.searched();
    const paired = list.filter((r) => r.mine.length).length;
    return { all: list.length, paired, unpaired: list.length - paired };
  });

  protected readonly shown = computed(() => {
    const filter = this.pairFilter();
    return this.searched().filter(
      (r) => filter === 'all' || (filter === 'paired') === r.mine.length > 0,
    );
  });

  protected readonly pageRows = computed(() =>
    pageSlice(this.shown(), this.pageNumber(), this.pageSize()),
  );

  protected readonly reportDay = computed(() => {
    const date = this.market.value()?.reportDate;
    return date ? this.day(date, true) : '';
  });

  protected readonly filtersOn = computed(
    () => !!this.search().trim() || this.group() !== 'all' || this.pairFilter() !== 'all',
  );

  /** Reads the prices again from the database, without the copy kept in the browser. */
  protected refresh(): void {
    this.fresh = true;
    this.notice.set(null);
    this.market.reload();
  }

  protected setSearch(value: string): void {
    this.search.set(value);
    this.setPage(1);
  }

  protected setGroup(value: UsdaGroup | 'all'): void {
    this.group.set(value);
    this.setPage(1);
  }

  protected setPairFilter(value: PairFilter): void {
    this.pairFilter.set(value);
    this.setPage(1);
  }

  protected clearFilters(): void {
    this.search.set('');
    this.group.set('all');
    this.pairFilter.set('all');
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

  protected onSaved(): void {
    this.notice.set({ tone: 'success', text: () => this.t().usda.detail.saved });
  }

  protected money(value: number): string {
    return `$${priceText(value)}`;
  }

  /** What the coloured box says to a screen reader. */
  protected changeText(quote: UsdaQuote): string {
    const u = this.t().usda;
    if (quote.change === null) return u.firstDay;
    if (quote.change > 0) return u.up(this.money(quote.change));
    if (quote.change < 0) return u.down(this.money(-quote.change));
    return u.unchanged;
  }

  /** The last day of a line, when it is not the latest day of the report. */
  protected oldDay(quote: UsdaQuote): string {
    const market = this.market.value();
    const date = market?.dates[quote.at];
    return date && date !== market?.reportDate ? this.t().usda.onDay(this.day(date)) : '';
  }

  private day(iso: string, weekday = false): string {
    const [y, m, d] = iso.split('-').map(Number);
    return new Intl.DateTimeFormat(this.i18n.language(), {
      weekday: weekday ? 'short' : undefined,
      day: 'numeric',
      month: 'short',
    }).format(new Date(y, m - 1, d));
  }
}

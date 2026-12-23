import { Component, computed, inject, linkedSignal, resource, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { LucideDownload, LucideLoaderCircle, LucideSearch } from '@lucide/angular';
import { todayIso } from '../../core/estimates/estimate';
import { I18nService } from '../../core/i18n/i18n.service';
import { PdfService } from '../../core/pdf/pdf.service';
import {
  HISTORY_RANGES,
  type HistoryRange,
  type PriceChange,
  changeKind,
  changePercent,
  matchesChangeSearch,
  priceHistoryFileName,
  rangeStart,
} from '../../core/produce/price-history';
import { PRODUCE_CATEGORIES, type ProduceCategory } from '../../core/produce/produce';
import { ProduceService } from '../../core/produce/produce.service';
import { priceText } from '../../core/products/product';
import { FormAlert } from '../../shared/ui/form-alert';
import { DEFAULT_PAGE_SIZE, Paginator, pageSlice } from '../../shared/ui/paginator';
import { EmptyState } from '../../shared/ui/empty-state';
import { ListSkeleton } from '../../shared/ui/list-skeleton';

/** Every price change of the fresh produce, newest first (`/price-history`). */
@Component({
  selector: 'app-price-history-page',
  imports: [
    ListSkeleton,
    EmptyState,
    NgTemplateOutlet,
    RouterLink,
    LucideDownload,
    LucideLoaderCircle,
    LucideSearch,
    FormAlert,
    Paginator,
  ],
  templateUrl: './price-history-page.html',
})
export class PriceHistoryPage {
  private readonly produce = inject(ProduceService);
  private readonly items = this.produce.watchAll();
  /** QuickBooks code per item, so the search finds a change by its item's code. */
  private readonly codes = computed(
    () => new Map((this.items.items() ?? []).map((p) => [p.id, p.code])),
  );
  private readonly i18n = inject(I18nService);
  private readonly files = inject(PdfService);
  protected readonly t = this.i18n.t;

  protected readonly ranges = HISTORY_RANGES;
  protected readonly groups = PRODUCE_CATEGORIES;

  protected readonly range = signal<HistoryRange>('30d');
  protected readonly search = signal('');
  protected readonly group = signal<ProduceCategory | ''>('');
  protected readonly person = signal('');

  protected readonly history = resource({
    params: () => this.range(),
    loader: ({ params }) => this.produce.historySince(rangeStart(params, new Date())),
  });

  private readonly loaded = computed(() => this.history.value() ?? []);

  /** Who made changes in these dates, for the "Quién" list. */
  protected readonly people = computed(() => {
    const byId = new Map<string, string>();
    for (const c of this.loaded()) {
      if (c.by && !byId.has(c.by)) byId.set(c.by, c.byName || c.by);
    }
    return [...byId]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  protected readonly shown = computed(() => {
    const group = this.group();
    const person = this.person();
    return this.loaded().filter(
      (c) =>
        (!group || c.category === group) &&
        (!person || c.by === person) &&
        matchesChangeSearch(c, this.search(), this.codes().get(c.produceId)),
    );
  });

  protected readonly summary = computed(() => {
    const kinds = this.shown().map(changeKind);
    return this.t().produce.historyPage.summary(
      kinds.length,
      kinds.filter((k) => k === 'up').length,
      kinds.filter((k) => k === 'down').length,
      kinds.filter((k) => k === 'first').length,
    );
  });

  /** Back to the first page whenever the list changes. */
  protected readonly pageNumber = linkedSignal({ source: this.shown, computation: () => 1 });
  protected readonly pageSize = signal<number>(DEFAULT_PAGE_SIZE);
  protected readonly rows = computed(() =>
    pageSlice(this.shown(), this.pageNumber(), this.pageSize()),
  );

  protected money(price: number | null): string {
    return price === null ? '—' : `$${priceText(price)}`;
  }

  protected kind(c: PriceChange) {
    return changeKind(c);
  }

  protected percent(c: PriceChange): string {
    const pct = changePercent(c) ?? 0;
    return `${pct > 0 ? '+' : '−'}${Math.abs(pct)}%`;
  }

  protected when(c: PriceChange): string {
    const date = c.at?.toDate?.() ?? new Date();
    const now = new Date();
    const time = new Intl.DateTimeFormat(this.i18n.language(), {
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
    if (date.toDateString() === now.toDateString()) return `${this.t().produce.today} ${time}`;
    const day = new Intl.DateTimeFormat(this.i18n.language(), {
      day: 'numeric',
      month: 'short',
      year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
    }).format(date);
    return `${day} ${time}`;
  }

  protected setRange(range: HistoryRange): void {
    this.range.set(range);
    this.person.set('');
  }

  protected setGroup(value: string): void {
    this.group.set(
      (PRODUCE_CATEGORIES as readonly string[]).includes(value) ? (value as ProduceCategory) : '',
    );
  }

  protected readonly exporting = signal(false);
  protected readonly exportFailed = signal(false);

  protected async download(): Promise<void> {
    const changes = this.shown();
    if (this.exporting() || !changes.length) return;
    this.exporting.set(true);
    this.exportFailed.set(false);
    try {
      const { priceHistoryXlsx } = await import('../../core/produce/price-history-xlsx');
      const t = this.t().produce;
      const h = t.historyPage;
      const blob = priceHistoryXlsx(changes, {
        title: h.sheetTitle,
        subtitle: `${h.ranges[this.range()]} · ${this.summary()}`,
        headers: [
          h.colDate,
          h.colProduct,
          t.colUnit,
          h.groupLabel,
          h.colBefore,
          h.colAfter,
          h.colChange,
          h.colBy,
        ],
        groups: t.categories,
        firstPrice: t.firstPrice,
        cleared: t.priceHistory.cleared,
        when: (c) => this.when(c),
      });
      this.files.download(blob, priceHistoryFileName(todayIso()));
    } catch {
      this.exportFailed.set(true);
    } finally {
      this.exporting.set(false);
    }
  }
}

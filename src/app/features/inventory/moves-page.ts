import { Component, computed, inject, input, linkedSignal, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LucideArrowLeft, LucideDownload, LucideLoaderCircle, LucideSearch } from '@lucide/angular';
import { todayIso } from '../../core/estimates/estimate';
import { I18nService } from '../../core/i18n/i18n.service';
import {
  MOVE_FILTERS,
  MOVE_RANGES,
  type Move,
  type MoveFilter,
  type MoveRange,
  meetsMoveFilter,
  matchesMoveSearch,
  moveRangeStart,
  movesFileName,
  qtyText,
} from '../../core/inventory/inventory';
import { InventoryService } from '../../core/inventory/inventory.service';
import { ProduceService } from '../../core/produce/produce.service';
import { PdfService } from '../../core/pdf/pdf.service';
import { FormAlert } from '../../shared/ui/form-alert';
import { DEFAULT_PAGE_SIZE, Paginator, pageSlice } from '../../shared/ui/paginator';
import { signedQty, whenText } from './inventory-text';
import { MoveKindBadge } from './stock-badges';
import { EmptyState } from '../../shared/ui/empty-state';
import { ListSkeleton } from '../../shared/ui/list-skeleton';

/** Everything that came in and went out, newest first (`/inventory/moves`). */
@Component({
  selector: 'app-moves-page',
  imports: [
    ListSkeleton,
    EmptyState,
    RouterLink,
    LucideArrowLeft,
    LucideDownload,
    LucideLoaderCircle,
    LucideSearch,
    FormAlert,
    Paginator,
    MoveKindBadge,
  ],
  templateUrl: './moves-page.html',
})
export class MovesPage {
  private readonly inventory = inject(InventoryService);
  private readonly produce = inject(ProduceService).watchAll();
  /** QuickBooks code per item, so the search finds a movement by its item's code. */
  private readonly codes = computed(
    () => new Map((this.produce.items() ?? []).map((p) => [p.id, p.code])),
  );
  private readonly i18n = inject(I18nService);
  private readonly files = inject(PdfService);
  protected readonly t = this.i18n.t;

  /** `?q=` a search to start with, `?range=` the dates. */
  readonly q = input<string>();
  readonly range = input<string>();

  protected readonly ranges = MOVE_RANGES;
  protected readonly filters = MOVE_FILTERS;

  protected readonly rangeOn = linkedSignal<MoveRange>(() => {
    const r = this.range();
    return (MOVE_RANGES as readonly string[]).includes(r ?? '') ? (r as MoveRange) : '7d';
  });
  protected readonly search = linkedSignal(() => this.q() ?? '');
  protected readonly filter = signal<MoveFilter>('all');

  protected readonly moves = resource({
    params: () => this.rangeOn(),
    loader: ({ params }) => this.inventory.movesSince(moveRangeStart(params, new Date())),
  });

  protected readonly shown = computed(() =>
    (this.moves.value() ?? []).filter(
      (m) =>
        meetsMoveFilter(m, this.filter()) &&
        matchesMoveSearch(m, this.search(), this.codes().get(m.produceId)),
    ),
  );

  protected readonly pageNumber = linkedSignal({ source: this.shown, computation: () => 1 });
  protected readonly pageSize = signal<number>(DEFAULT_PAGE_SIZE);
  protected readonly rows = computed(() =>
    pageSlice(this.shown(), this.pageNumber(), this.pageSize()),
  );

  protected when(m: Move): string {
    return whenText(m.at?.toDate?.() ?? null, this.t(), this.i18n.language());
  }

  protected signed(m: Move): string {
    return signedQty(m.qty);
  }

  protected after(m: Move): string {
    return qtyText(m.after);
  }

  protected readonly exporting = signal(false);
  protected readonly exportFailed = signal(false);

  protected async download(): Promise<void> {
    const moves = this.shown();
    if (this.exporting() || !moves.length) return;
    this.exporting.set(true);
    this.exportFailed.set(false);
    try {
      const { movesXlsx } = await import('../../core/inventory/moves-xlsx');
      const t = this.t().inventory;
      const blob = movesXlsx(moves, {
        title: t.movesSheetTitle,
        subtitle: `${t.ranges[this.rangeOn()]} · ${t.movesFilters[this.filter()]}`,
        headers: [
          t.colWhen,
          t.colKind,
          this.t().produce.colName,
          this.t().produce.colUnit,
          t.boxes,
          t.colLeft,
          t.colRef,
          t.colBy,
        ],
        kinds: t.kinds,
        when: (m) => this.when(m),
      });
      this.files.download(blob, movesFileName(todayIso()));
    } catch {
      this.exportFailed.set(true);
    } finally {
      this.exporting.set(false);
    }
  }
}

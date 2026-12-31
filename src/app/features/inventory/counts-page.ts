import { Component, DOCUMENT, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  LucideArrowLeft,
  LucideClipboardList,
  LucideLoaderCircle,
  LucidePlay,
  LucidePrinter,
} from '@lucide/angular';
import { todayIso } from '../../core/estimates/estimate';
import { I18nService } from '../../core/i18n/i18n.service';
import { qtyText, stockRows, stockSorter } from '../../core/inventory/inventory';
import { InventoryService } from '../../core/inventory/inventory.service';
import {
  type PhysicalCount,
  countDayLabel,
  isClosed,
  savedSummary,
} from '../../core/inventory/physical-count';
import { PhysicalCountService } from '../../core/inventory/physical-count.service';
import { countSheetFileName } from '../../core/pdf/count-sheet';
import { PdfService } from '../../core/pdf/pdf.service';
import { ProduceService } from '../../core/produce/produce.service';
import { EmptyState } from '../../shared/ui/empty-state';
import { FormAlert } from '../../shared/ui/form-alert';
import { ListSkeleton } from '../../shared/ui/list-skeleton';
import { type Notice, NoticeService } from '../../shared/ui/notice.service';
import { DEFAULT_PAGE_SIZE, Paginator, pageSlice } from '../../shared/ui/paginator';
import { CountAlert } from './count-alert';
import { CountStatusBadge } from './count-status';

/** The daily physical counts, newest first (`/inventory/counts`), and today's to start or go on. */
@Component({
  selector: 'app-counts-page',
  imports: [
    RouterLink,
    LucideArrowLeft,
    LucideClipboardList,
    LucideLoaderCircle,
    LucidePlay,
    LucidePrinter,
    CountAlert,
    CountStatusBadge,
    EmptyState,
    FormAlert,
    ListSkeleton,
    Paginator,
  ],
  templateUrl: './counts-page.html',
})
export class CountsPage {
  private readonly i18n = inject(I18nService);
  private readonly pdf = inject(PdfService);
  private readonly document = inject(DOCUMENT);
  protected readonly t = this.i18n.t;

  private readonly history = inject(PhysicalCountService).watch();
  protected readonly produce = inject(ProduceService).watchAll();
  private readonly live = inject(InventoryService).watchStock();
  protected readonly loadFailed = this.history.error;
  protected readonly loading = computed(() => !this.loadFailed() && !this.history.counts());
  protected readonly notice = signal<Notice | null>(inject(NoticeService).take());

  protected readonly today = todayIso();
  protected readonly list = computed(() => this.history.counts() ?? []);
  protected readonly todayCount = computed(
    () => this.list().find((c) => c.day === this.today) ?? null,
  );

  protected readonly pageNumber = signal(1);
  protected readonly pageSize = signal<number>(DEFAULT_PAGE_SIZE);
  protected readonly page = computed(() =>
    pageSlice(this.list(), this.pageNumber(), this.pageSize()),
  );

  protected readonly printing = signal(false);
  protected readonly printFailed = signal(false);

  protected dayLabel(c: PhysicalCount): string {
    return countDayLabel(c.day, this.i18n.language(), true);
  }

  /** Items counted, with a difference, and boxes short and over; while open, only counted. */
  protected figures(c: PhysicalCount) {
    if (!isClosed(c)) return { counted: c.counts.size, diffs: null, short: null, over: null };
    const s = savedSummary(c);
    return { counted: s.counted, diffs: s.diffs, short: s.short, over: s.over };
  }

  protected qty(n: number): string {
    return qtyText(n);
  }

  /** Where a count opens: counting for today's open one, the review otherwise. */
  protected link(c: PhysicalCount): string[] {
    return c.status === 'open' && c.day === this.today
      ? ['/inventory/count']
      : ['/inventory/counts', c.day];
  }

  protected action(c: PhysicalCount): string {
    const open = this.t().inventory.openCount;
    // An open count of another day can only be reviewed.
    return c.status === 'open' && c.day !== this.today ? open.done : open[c.status];
  }

  /** A blank sheet to count on paper: every item, no app quantities. */
  protected async printBlank(): Promise<void> {
    if (this.printing()) return;
    const tab = this.document.defaultView?.open('', '_blank') ?? null;
    this.printing.set(true);
    this.printFailed.set(false);
    try {
      const rows = stockRows(this.produce.items() ?? [], this.live.stock() ?? new Map())
        .filter((r) => r.item.active || r.stock)
        .sort(stockSorter('group'));
      const blob = await this.pdf.countSheet(rows.map((r) => r.item));
      this.pdf.open(
        new File([blob], countSheetFileName(this.today), { type: 'application/pdf' }),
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

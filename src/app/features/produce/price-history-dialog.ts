import {
  Component,
  type ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  resource,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { LucideArrowLeft, LucideLoaderCircle, LucideX } from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';
import {
  type PriceChange,
  changeKind,
  changePercent,
  historyStats,
} from '../../core/produce/price-history';
import type { Produce } from '../../core/produce/produce';
import { ProduceService } from '../../core/produce/produce.service';
import { priceText } from '../../core/products/product';
import { FormAlert } from '../../shared/ui/form-alert';
import { ProduceNamePipe } from '../../shared/produce/produce-name.pipe';

/** Size of the chart's drawing, in its own units (it scales to the panel). */
const CHART = { width: 400, height: 96, pad: 8 } as const;

/**
 * The price history of one fresh item: a panel at the side on wide screens and the whole screen
 * on phones, opened from the date in "Precio cambió".
 */
@Component({
  selector: 'app-price-history-dialog',
  imports: [ProduceNamePipe, RouterLink, LucideArrowLeft, LucideLoaderCircle, LucideX, FormAlert],
  templateUrl: './price-history-dialog.html',
})
export class PriceHistoryDialog {
  private readonly produce = inject(ProduceService);
  private readonly i18n = inject(I18nService);
  protected readonly t = this.i18n.t;

  readonly item = input.required<Produce>();
  readonly closed = output<void>();

  protected readonly history = resource({
    params: () => this.item().id,
    loader: ({ params }) => this.produce.historyOf(params),
  });

  protected readonly changes = computed(() => this.history.value() ?? []);
  protected readonly stats = computed(() => historyStats(this.changes()));

  /** One point per known price, oldest first, scaled to the chart. */
  protected readonly chart = computed(() => {
    const oldestFirst = [...this.changes()].reverse();
    const prices: number[] = [];
    if (oldestFirst[0]?.before != null) prices.push(oldestFirst[0].before);
    for (const c of oldestFirst) if (c.after !== null) prices.push(c.after);
    if (prices.length < 2) return null;
    const low = Math.min(...prices);
    const high = Math.max(...prices);
    const span = high - low || 1;
    const { width, height, pad } = CHART;
    const points = prices.map((price, i) => ({
      x: pad + (i * (width - 2 * pad)) / (prices.length - 1),
      y: high === low ? height / 2 : pad + ((high - price) * (height - 2 * pad)) / span,
    }));
    return {
      points,
      line: points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '),
      label: this.t().produce.priceHistory.chart(this.money(low), this.money(high)),
    };
  });

  protected readonly chartBox = `0 0 ${CHART.width} ${CHART.height}`;

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  close(): void {
    this.dialog().nativeElement.close();
  }

  protected money(price: number | null): string {
    return price === null ? this.t().produce.priceHistory.noPrice : `$${priceText(price)}`;
  }

  protected kind(c: PriceChange) {
    return changeKind(c);
  }

  /** "▲ $3.00 (+8.6%)" without the arrow, which the template colours. */
  protected difference(c: PriceChange): string {
    if (c.before === null || c.after === null) return '';
    const pct = changePercent(c) ?? 0;
    const sign = pct > 0 ? '+' : '−';
    return `$${priceText(Math.abs(c.after - c.before))} (${sign}${Math.abs(pct)}%)`;
  }

  protected when(c: PriceChange): string {
    const date = c.at?.toDate?.() ?? new Date();
    return new Intl.DateTimeFormat(this.i18n.language(), {
      day: 'numeric',
      month: 'short',
      year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
  }

  /** A click on the dialog itself (not its content) is a click on the backdrop. */
  protected onDialogClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.close();
  }
}

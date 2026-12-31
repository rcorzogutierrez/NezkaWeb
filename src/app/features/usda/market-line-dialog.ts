import {
  Component,
  type ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  LucideArrowLeft,
  LucideCheck,
  LucideLoaderCircle,
  LucideSearch,
  LucideX,
} from '@lucide/angular';
import { errorKey, type ErrorKey } from '../../core/auth/auth-errors';
import { I18nService } from '../../core/i18n/i18n.service';
import { type Produce, matchesProduceSearch } from '../../core/produce/produce';
import { ProduceService } from '../../core/produce/produce.service';
import { priceText } from '../../core/products/product';
import {
  type UsdaLine,
  lineDetail,
  midSeries,
  quoteOf,
  rangeBefore,
  suggestionsFor,
} from '../../core/usda/usda';
import { FormAlert } from '../../shared/ui/form-alert';
import { ProduceNamePipe } from '../../shared/produce/produce-name.pipe';

/** Size of the chart's drawing, in its own units (it scales to the panel). */
const CHART = { width: 440, height: 172, left: 40, right: 8, top: 24, bottom: 22 } as const;

/** Most search results shown under the search box. */
const SEARCH_RESULTS = 6;

/**
 * One USDA line: its last prices, a chart of the last days and the pairing with Rafa's produce
 * items. A panel at the side on wide screens and the whole screen on phones.
 */
@Component({
  selector: 'app-market-line-dialog',
  imports: [
    ProduceNamePipe,
    LucideArrowLeft,
    LucideCheck,
    LucideLoaderCircle,
    LucideSearch,
    LucideX,
    FormAlert,
  ],
  templateUrl: './market-line-dialog.html',
})
export class MarketLineDialog {
  private readonly produce = inject(ProduceService);
  private readonly i18n = inject(I18nService);
  protected readonly t = this.i18n.t;

  readonly line = input.required<UsdaLine>();
  /** The market's days, aligned with the line's prices. */
  readonly dates = input.required<readonly string[]>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  private readonly items = this.produce.watchAll().items;

  protected readonly detail = computed(() => lineDetail(this.line()));
  protected readonly quote = computed(() => quoteOf(this.line()));
  protected readonly weekAgo = computed(() => rangeBefore(this.line(), this.dates(), 7));
  protected readonly monthAgo = computed(() => rangeBefore(this.line(), this.dates(), 28));

  /** Items paired with this line when the panel opened. */
  private readonly pairedAtStart = computed(() =>
    (this.items() ?? []).filter((p) => p.usdaKey === this.line().key),
  );

  /** What the person ticked; starts as the saved pairing. */
  private readonly picked = signal<ReadonlySet<string> | null>(null);
  protected readonly checked = computed(
    () => this.picked() ?? new Set(this.pairedAtStart().map((p) => p.id)),
  );

  /** Items found with the search and ticked, so they stay in the list. */
  private readonly added = signal<readonly string[]>([]);

  /** Paired, suggested and added items, each once. */
  protected readonly options = computed(() => {
    const all = this.items() ?? [];
    const byId = new Map(all.map((p) => [p.id, p]));
    const list: Produce[] = [];
    const seen = new Set<string>();
    const push = (p: Produce | undefined) => {
      if (p && !seen.has(p.id)) {
        seen.add(p.id);
        list.push(p);
      }
    };
    this.pairedAtStart().forEach(push);
    suggestionsFor(
      this.line(),
      all.filter((p) => p.active),
    ).forEach(push);
    this.added().forEach((id) => push(byId.get(id)));
    return list;
  });

  protected readonly suggestedIds = computed(
    () =>
      new Set(
        suggestionsFor(
          this.line(),
          (this.items() ?? []).filter((p) => p.active),
        ).map((p) => p.id),
      ),
  );

  protected readonly search = signal('');
  protected readonly results = computed(() => {
    const q = this.search().trim();
    if (!q) return [];
    const shown = new Set(this.options().map((p) => p.id));
    return (this.items() ?? [])
      .filter((p) => !shown.has(p.id) && matchesProduceSearch(p, q))
      .slice(0, SEARCH_RESULTS);
  });

  protected readonly saving = signal(false);
  protected readonly error = signal<ErrorKey | null>(null);

  protected readonly dirty = computed(() => {
    const now = this.checked();
    const before = new Set(this.pairedAtStart().map((p) => p.id));
    return now.size !== before.size || [...now].some((id) => !before.has(id));
  });

  /** The first ticked item with a price, drawn as a line on the chart. */
  private readonly mine = computed(() =>
    this.options().find((p) => this.checked().has(p.id) && p.price !== null),
  );

  protected readonly chartBox = `0 0 ${CHART.width} ${CHART.height}`;

  protected readonly chart = computed(() => {
    const line = this.line();
    const days = line.lo.length;
    const known = line.lo
      .map((lo, i) => ({ i, lo, hi: line.hi[i] ?? lo }))
      .filter((d): d is { i: number; lo: number; hi: number } => d.lo !== null && d.hi !== null);
    if (known.length < 2) return null;
    const mine = this.mine()?.price ?? null;
    const values = known.flatMap((d) => [d.lo, d.hi]).concat(mine === null ? [] : [mine]);
    const low = Math.floor(Math.min(...values));
    const high = Math.ceil(Math.max(...values));
    const span = high - low || 1;
    const { width, height, left, right, top, bottom } = CHART;
    const x = (i: number) => left + (i * (width - left - right)) / Math.max(1, days - 1);
    const y = (v: number) => top + ((high - v) * (height - top - bottom)) / span;
    const f = (n: number) => n.toFixed(1);
    const band =
      known.map((d, k) => `${k ? 'L' : 'M'}${f(x(d.i))},${f(y(d.hi))}`).join(' ') +
      ' ' +
      [...known]
        .reverse()
        .map((d) => `L${f(x(d.i))},${f(y(d.lo))}`)
        .join(' ') +
      ' Z';
    const mids = midSeries(line);
    const mid = known.map((d) => `${f(x(d.i))},${f(y(mids[d.i] ?? d.lo))}`).join(' ');
    const ticks = [low, Math.round((low + high) / 2), high]
      .filter((v, i, a) => a.indexOf(v) === i)
      .map((v) => ({ y: f(y(v)), label: `$${v}` }));
    const dates = this.dates();
    return {
      band,
      mid,
      ticks,
      left,
      right: width - right,
      bottomY: height - 4,
      first: this.day(dates[known[0].i]),
      last: this.day(dates[known.at(-1)?.i ?? 0]),
      mine:
        mine === null
          ? null
          : { y: f(y(mine)), label: this.t().usda.detail.yourLine(this.money(mine)) },
      label: this.t().usda.detail.chart(this.money(low), this.money(high)),
    };
  });

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  close(): void {
    this.dialog().nativeElement.close();
  }

  protected toggle(p: Produce, on: boolean): void {
    const next = new Set(this.checked());
    if (on) next.add(p.id);
    else next.delete(p.id);
    this.picked.set(next);
  }

  /** Ticks an item found with the search and keeps it in the list. */
  protected addFromSearch(p: Produce): void {
    this.added.update((list) => [...list, p.id]);
    this.toggle(p, true);
    this.search.set('');
  }

  /** "Now with: Limes · 40 lb cartons" for an item paired with another line. */
  protected elsewhere(p: Produce): boolean {
    return !!p.usdaKey && p.usdaKey !== this.line().key;
  }

  async save(): Promise<void> {
    if (this.saving()) return;
    if (!this.dirty()) {
      this.close();
      return;
    }
    const key = this.line().key;
    const before = new Set(this.pairedAtStart().map((p) => p.id));
    const now = this.checked();
    const add = [...now].filter((id) => !before.has(id));
    const remove = [...before].filter((id) => !now.has(id));
    this.saving.set(true);
    this.error.set(null);
    try {
      await this.produce.setUsdaKey(add, key);
      await this.produce.setUsdaKey(remove, null);
      this.saved.emit();
      this.close();
    } catch (e) {
      this.error.set(errorKey(e));
    } finally {
      this.saving.set(false);
    }
  }

  protected money(value: number): string {
    return `$${priceText(value)}`;
  }

  protected range(r: { low: number; high: number } | null): string {
    if (!r) return '—';
    return r.low === r.high ? this.money(r.low) : `${this.money(r.low)}–${this.money(r.high)}`;
  }

  private day(iso: string | undefined): string {
    if (!iso) return '';
    const [y, m, d] = iso.split('-').map(Number);
    return new Intl.DateTimeFormat(this.i18n.language(), { day: 'numeric', month: 'short' }).format(
      new Date(y, m - 1, d),
    );
  }

  /** A click on the dialog itself (not its content) is a click on the backdrop. */
  protected onDialogClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.close();
  }
}

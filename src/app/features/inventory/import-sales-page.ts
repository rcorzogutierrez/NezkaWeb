import { Component, computed, inject, linkedSignal, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  LucideArrowLeft,
  LucideCheck,
  LucideCircleCheck,
  LucideCircleHelp,
  LucideCopy,
  LucideFileSpreadsheet,
  LucideInfo,
  LucideLink,
  LucideLoaderCircle,
  LucideSparkles,
  LucideTriangleAlert,
  LucideUpload,
} from '@lucide/angular';
import { type ErrorKey, errorKey } from '../../core/auth/auth-errors';
import { ImportFileError, readRows } from '../../core/clients/quickbooks-import';
import { I18nService } from '../../core/i18n/i18n.service';
import { nextDay, qtyText, roundQty } from '../../core/inventory/inventory';
import { InventoryService, type SaleToApply } from '../../core/inventory/inventory.service';
import {
  type ItemGroup,
  type ItemMap,
  type MatchSource,
  SalesFileError,
  type SalesLine,
  groupByItem,
  matchItem,
  parseSalesRows,
  reportSpan,
  suggestItems,
} from '../../core/inventory/qb-sales';
import { PRODUCE_CATEGORIES, type Produce, produceName } from '../../core/produce/produce';
import { ProduceService } from '../../core/produce/produce.service';
import { UnsavedChanges } from '../../core/session/unsaved-changes.service';
import { FormAlert } from '../../shared/ui/form-alert';
import { DEFAULT_PAGE_SIZE, Paginator, pageSlice } from '../../shared/ui/paginator';
import { importSpan, shortDay } from './inventory-text';

/** What is chosen for an item: an item id, "skip" (not Produce) or '' (not chosen yet). */
type Choice = string;
const SKIP = 'skip';

type RowStatus = 'remembered' | 'code' | 'name' | 'chosen' | 'need' | 'skip' | 'done';
type Filter = 'all' | 'need' | 'matched' | 'skip' | 'done';

interface Row {
  readonly group: ItemGroup;
  readonly choice: Choice;
  readonly status: RowStatus;
  /** Items with a similar name, shown first in the list while nothing is chosen. */
  readonly similar: readonly Produce[];
}

type FileError = 'oldExcel' | 'unreadable' | 'noQtyColumn' | 'noLines';

/**
 * Takes out of the stock what was sold, from QuickBooks' "Sales by Item Detail" report
 * (`/inventory/import`): upload, pair each QuickBooks item with an item of the app, apply.
 */
@Component({
  selector: 'app-import-sales-page',
  imports: [
    RouterLink,
    LucideArrowLeft,
    LucideCheck,
    LucideCircleCheck,
    LucideCircleHelp,
    LucideCopy,
    LucideFileSpreadsheet,
    LucideInfo,
    LucideLink,
    LucideLoaderCircle,
    LucideSparkles,
    LucideTriangleAlert,
    LucideUpload,
    FormAlert,
    Paginator,
  ],
  templateUrl: './import-sales-page.html',
})
export class ImportSalesPage {
  private readonly inventory = inject(InventoryService);
  private readonly i18n = inject(I18nService);
  protected readonly t = this.i18n.t;

  private readonly produce = inject(ProduceService).watchAll();
  private readonly stock = this.inventory.watchStock().stock;
  protected readonly lastImport = resource({ loader: () => this.inventory.lastImport() });

  protected readonly step = signal<'upload' | 'review' | 'done'>('upload');
  protected readonly reading = signal(false);
  protected readonly fileError = signal<FileError | null>(null);
  protected readonly dragging = signal(false);

  protected readonly fileName = signal('');
  private readonly lines = signal<readonly SalesLine[]>([]);
  private readonly imported = signal<ReadonlySet<string>>(new Set());
  private readonly map = signal<ItemMap>(new Map());
  /** Choices typed by the person, by item key; the rest come from the automatic pairing. */
  private readonly chosen = signal<ReadonlyMap<string, Choice>>(new Map());

  protected readonly filter = signal<Filter>('all');
  protected readonly saving = signal(false);
  protected readonly error = signal<ErrorKey | null>(null);
  protected readonly result = signal<{ lines: number; boxes: number } | null>(null);

  private readonly items = computed(() => this.produce.items() ?? []);
  private readonly byId = computed(() => new Map(this.items().map((p) => [p.id, p])));

  /** Items to choose from, by group: the ones sold first. */
  protected readonly options = computed(() =>
    PRODUCE_CATEGORIES.map((category) => ({
      category,
      items: this.items()
        .filter((p) => p.category === category)
        .sort((a, b) => Number(b.active) - Number(a.active)),
    })).filter((g) => g.items.length),
  );

  private readonly groups = computed(() => groupByItem(this.lines(), this.imported()));

  private readonly auto = computed(() => {
    const auto = new Map<string, { choice: Choice; source: MatchSource }>();
    for (const g of this.groups()) {
      const m = matchItem(g.item, this.items(), this.map());
      auto.set(g.key, { choice: m.skip ? SKIP : (m.produceId ?? ''), source: m.source });
    }
    return auto;
  });

  protected readonly rows = computed<readonly Row[]>(() =>
    this.groups().map((group) => {
      const typed = this.chosen().get(group.key);
      const auto = this.auto().get(group.key)!;
      const choice = typed ?? auto.choice;
      let status: RowStatus;
      if (!group.lines.length) status = 'done';
      else if (choice === SKIP) status = 'skip';
      else if (!choice) status = 'need';
      else if (typed !== undefined && typed !== auto.choice) status = 'chosen';
      else status = auto.source === 'none' ? 'chosen' : auto.source;
      const similar = status === 'need' ? suggestItems(group.item, this.items()) : [];
      return { group, choice, status, similar };
    }),
  );

  protected readonly counts = computed(() => {
    const rows = this.rows();
    const of = (f: Filter) => rows.filter((r) => this.inFilter(r, f)).length;
    return {
      all: rows.length,
      need: of('need'),
      matched: of('matched'),
      skip: of('skip'),
      done: of('done'),
    };
  });

  protected readonly filters: readonly Filter[] = ['all', 'need', 'matched', 'skip', 'done'];

  protected readonly shown = computed(() =>
    this.rows().filter((r) => this.inFilter(r, this.filter())),
  );

  /** Back to page 1 with another filter or file; choosing an item keeps the page. */
  protected readonly pageNumber = linkedSignal({
    source: () => [this.filter(), this.lines()] as const,
    computation: () => 1,
  });
  protected readonly pageSize = signal<number>(DEFAULT_PAGE_SIZE);
  protected readonly page = computed(() =>
    pageSlice(this.shown(), this.pageNumber(), this.pageSize()),
  );

  private inFilter(r: Row, f: Filter): boolean {
    switch (f) {
      case 'all':
        return true;
      case 'need':
        return r.status === 'need';
      case 'matched':
        return (
          r.status === 'remembered' ||
          r.status === 'code' ||
          r.status === 'name' ||
          r.status === 'chosen'
        );
      case 'skip':
        return r.status === 'skip';
      case 'done':
        return r.status === 'done';
    }
  }

  /** The lines to take out, each with its item. */
  private readonly toApply = computed<readonly SaleToApply[]>(() => {
    const list: SaleToApply[] = [];
    for (const r of this.rows()) {
      const item = r.choice && r.choice !== SKIP ? this.byId().get(r.choice) : undefined;
      if (!item) continue;
      for (const line of r.group.lines) list.push({ line, item });
    }
    return list;
  });

  protected readonly summary = computed(() => {
    const apply = this.toApply();
    const byItem = new Map<string, number>();
    for (const { line, item } of apply) byItem.set(item.id, (byItem.get(item.id) ?? 0) + line.qty);
    const stock = this.stock();
    let out = 0;
    for (const [id, sold] of byItem) {
      const now = stock?.get(id)?.qty ?? 0;
      if (now > 0 && now - sold <= 0) out++;
    }
    return {
      boxes: roundQty(apply.reduce((s, a) => s + a.line.qty, 0)),
      products: byItem.size,
      out,
    };
  });

  protected readonly span = computed(() => reportSpan(this.lines()));

  /** "Del 11 dic al 12 dic · 18 facturas · 64 líneas". */
  protected readonly fileSummary = computed(() => {
    const s = this.span();
    const lang = this.i18n.language();
    return this.t().inventory.fileSummary(
      shortDay(s.from, lang),
      shortDay(s.to, lang),
      s.invoices,
      this.lines().length,
    );
  });

  protected readonly lastText = computed(() => {
    const last = this.lastImport.value();
    return last ? importSpan(last, this.t(), this.i18n.language()) : '';
  });

  /** Day after the last report, where the next one should start. */
  protected readonly fromDay = computed(() => {
    const last = this.lastImport.value();
    const day = last?.to ? nextDay(last.to) : '';
    return day ? shortDay(day, this.i18n.language()) : '';
  });

  constructor() {
    inject(UnsavedChanges).watch(() => this.step() === 'review' && !this.saving());
  }

  protected async open(file: File | undefined): Promise<void> {
    if (!file || this.reading()) return;
    this.reading.set(true);
    this.fileError.set(null);
    this.error.set(null);
    try {
      const rows = await readRows(file);
      const lines = parseSalesRows(rows);
      const [imported, map] = await Promise.all([
        this.inventory.importedKeys(lines),
        this.inventory.itemMap(),
      ]);
      this.fileName.set(file.name);
      this.lines.set(lines);
      this.imported.set(imported);
      this.map.set(map);
      this.chosen.set(new Map());
      this.filter.set(this.counts().need ? 'need' : 'all');
      this.step.set('review');
    } catch (e) {
      if (e instanceof SalesFileError) this.fileError.set(e.code);
      else if (e instanceof ImportFileError) {
        this.fileError.set(e.code === 'oldExcel' ? 'oldExcel' : 'unreadable');
      } else this.error.set(errorKey(e));
    } finally {
      this.reading.set(false);
    }
  }

  protected onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    void this.open(input.files?.[0]);
    input.value = '';
  }

  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    void this.open(event.dataTransfer?.files[0]);
  }

  protected onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(true);
  }

  protected choose(r: Row, value: string): void {
    this.chosen.update((m) => new Map(m).set(r.group.key, value));
  }

  /** Marks every item still to choose as not in the inventory (Nezka, resold): not taken out. */
  protected skipRest(): void {
    const need = this.rows().filter((r) => r.status === 'need');
    this.chosen.update((m) => {
      const next = new Map(m);
      for (const r of need) next.set(r.group.key, SKIP);
      return next;
    });
  }

  protected restart(): void {
    this.step.set('upload');
    this.lines.set([]);
    this.chosen.set(new Map());
    this.result.set(null);
    this.lastImport.reload();
  }

  protected boxes(n: number): string {
    return qtyText(Math.abs(n));
  }

  protected invoices(g: ItemGroup): string {
    const nums = [...new Set([...g.lines, ...g.done].map((l) => l.num).filter(Boolean))];
    if (nums.length <= 2) return nums.join(', ');
    return this.t().inventory.invoicesMore(nums[0], nums.length - 1);
  }

  protected customers(g: ItemGroup): string {
    const names = [...new Set(g.lines.map((l) => l.customer).filter(Boolean))];
    if (names.length <= 1) return names[0] ?? '';
    return this.t().inventory.customersMore(names[0], names.length - 1);
  }

  protected itemLabel(p: Produce): string {
    return produceName(p) + (p.unit ? ' · ' + p.unit : '');
  }

  protected async apply(): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    this.error.set(null);
    try {
      const pairings = new Map<string, { item: string; produceId: string | null }>();
      for (const r of this.rows()) {
        const typed = this.chosen().get(r.group.key);
        const kept = this.auto().get(r.group.key)?.source === 'remembered' && typed === undefined;
        if (!r.choice || r.status === 'done' || kept) continue;
        pairings.set(r.group.key, {
          item: r.group.item,
          produceId: r.choice === SKIP ? null : r.choice,
        });
      }
      const boxes = this.summary().boxes;
      const lines = await this.inventory.importSales(
        this.fileName(),
        this.toApply(),
        this.lines(),
        pairings,
      );
      this.result.set({ lines, boxes });
      this.step.set('done');
    } catch (e) {
      this.error.set(errorKey(e));
    } finally {
      this.saving.set(false);
    }
  }
}

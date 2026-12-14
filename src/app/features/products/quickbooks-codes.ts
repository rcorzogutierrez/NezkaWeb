import { Component, computed, inject, input, output, signal } from '@angular/core';
import { LucideHash, LucideInfo, LucideLoaderCircle } from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';
import type { Produce } from '../../core/produce/produce';
import { ProduceService } from '../../core/produce/produce.service';
import { type ProduceCodeChoice } from '../../core/produce/quickbooks-match';
import type { CodeChoice, ReadyCode } from '../../core/products/quickbooks-codes';
import { ProductsService } from '../../core/products/products.service';
import { DEFAULT_PAGE_SIZE, Paginator, pageSlice } from '../../shared/ui/paginator';

export type CodesTab = 'ready' | 'choose' | 'produce';

/** What is left to do, worked out by the Products page. */
export interface CodesWork {
  readonly ready: readonly ReadyCode[];
  readonly choose: readonly CodeChoice[];
  /** Undefined while the item list or the produce items are still loading. */
  readonly produce:
    { readonly choose: readonly ProduceCodeChoice[]; readonly unmatched: number } | undefined;
}

/** Key of one choice: products and produce items live in different collections. */
const productKey = (id: string) => `product:${id}`;
const produceKey = (id: string) => `produce:${id}`;

/**
 * "Códigos de QuickBooks" among the Products data tasks: the codes that match go in with one
 * button; for the doubtful products and the produce items the person picks one of the
 * candidates, or "no code for now" (remembered on this device so it is not asked again).
 */
@Component({
  selector: 'app-quickbooks-codes',
  imports: [LucideHash, LucideInfo, LucideLoaderCircle, Paginator],
  templateUrl: './quickbooks-codes.html',
})
export class QuickbooksCodes {
  private readonly products = inject(ProductsService);
  private readonly produceService = inject(ProduceService);
  protected readonly t = inject(I18nService).t;

  readonly work = input.required<CodesWork>();
  /** After saving: how many codes went in, or null when it failed. */
  readonly loaded = output<number | null>();
  /** Ids of products and produce items the person left without a code. */
  readonly skipped = output<readonly string[]>();

  protected readonly tabs: readonly CodesTab[] = ['ready', 'choose', 'produce'];
  protected readonly tab = signal<CodesTab>('ready');
  protected readonly page = signal(1);
  protected readonly pageSize = signal<number>(DEFAULT_PAGE_SIZE);
  protected readonly saving = signal(false);

  /** Code picked per key; '' is "no code for now". Unpicked keys are not in the map. */
  protected readonly picks = signal<ReadonlyMap<string, string>>(new Map());

  protected readonly counts = computed(() => {
    const w = this.work();
    return {
      ready: w.ready.length,
      choose: w.choose.length,
      produce: w.produce?.choose.length ?? 0,
    };
  });

  protected readonly readyRows = computed(() =>
    pageSlice(this.work().ready, this.page(), this.pageSize()),
  );
  protected readonly chooseRows = computed(() =>
    pageSlice(this.work().choose, this.page(), this.pageSize()),
  );
  protected readonly produceRows = computed(() =>
    pageSlice(this.work().produce?.choose ?? [], this.page(), this.pageSize()),
  );

  /** Codes picked for products and produce items that are still pending. */
  private readonly picked = computed(() => {
    const picks = this.picks();
    const w = this.work();
    const products = w.choose
      .map((c) => ({ id: c.product.id, code: picks.get(productKey(c.product.id)) }))
      .filter((c): c is { id: string; code: string } => c.code !== undefined);
    const produce = (w.produce?.choose ?? [])
      .map((c) => ({ id: c.item.id, code: picks.get(produceKey(c.item.id)) }))
      .filter((c): c is { id: string; code: string } => c.code !== undefined);
    return { products, produce };
  });

  protected readonly chosen = computed(() => {
    const { products, produce } = this.picked();
    return [...products, ...produce].filter((c) => c.code).length;
  });
  protected readonly total = computed(() => this.work().ready.length + this.chosen());
  /** Something to save: codes, or items set aside. */
  protected readonly canSave = computed(() => {
    const { products, produce } = this.picked();
    return this.total() > 0 || products.length + produce.length > 0;
  });

  protected productKey = productKey;
  protected produceKey = produceKey;

  protected setTab(tab: CodesTab): void {
    this.tab.set(tab);
    this.page.set(1);
  }

  protected pick(key: string, code: string): void {
    this.picks.update((m) => new Map(m).set(key, code));
  }

  protected pickedCode(key: string): string | undefined {
    return this.picks().get(key);
  }

  protected produceName(p: Produce): string {
    return p.unit ? `${p.name} · ${p.unit}` : p.name;
  }

  protected async save(): Promise<void> {
    if (this.saving() || !this.canSave()) return;
    this.saving.set(true);
    const { products, produce } = this.picked();
    const productCodes = [
      ...this.work().ready.map((r) => ({ id: r.product.id, code: r.code })),
      ...products.filter((c) => c.code),
    ];
    const produceCodes = produce.filter((c) => c.code);
    try {
      await this.products.setCodes(productCodes);
      await this.produceService.setCodes(produceCodes);
      this.skipped.emit([...products, ...produce].filter((c) => !c.code).map((c) => c.id));
      this.picks.set(new Map());
      this.page.set(1);
      this.loaded.emit(productCodes.length + produceCodes.length);
    } catch {
      this.loaded.emit(null);
    } finally {
      this.saving.set(false);
    }
  }
}

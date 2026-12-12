import { Component, computed, inject, resource } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  LucideCircleCheck,
  LucideFileSpreadsheet,
  LucideMessageCircle,
  LucideTriangleAlert,
} from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';
import { orderText, qtyText, stockRows, toOrder } from '../../core/inventory/inventory';
import { InventoryService } from '../../core/inventory/inventory.service';
import { ProduceService } from '../../core/produce/produce.service';
import { daysAgo } from '../inventory/inventory-text';

/** Most items listed on the card; the rest are on the inventory screen. */
const SHOWN = 6;

/**
 * Home page: the Produce items that are out or low ("Hay que pedir"), with the order ready to
 * send by WhatsApp, and when sales were last imported from QuickBooks. Only once the inventory
 * is in use.
 */
@Component({
  selector: 'app-inventory-card',
  imports: [
    RouterLink,
    LucideCircleCheck,
    LucideFileSpreadsheet,
    LucideMessageCircle,
    LucideTriangleAlert,
  ],
  template: `
    @if (inUse()) {
      <section
        class="rounded-2xl border bg-white max-lg:order-first"
        [class]="toOrder().length ? 'border-amber-300' : 'border-line'"
        aria-labelledby="home-inventory"
      >
        <div
          class="flex items-center justify-between gap-3 rounded-t-2xl border-b px-5 py-3"
          [class]="toOrder().length ? 'border-amber-300 bg-amber-50' : 'border-line'"
        >
          <h2 id="home-inventory" class="flex items-center gap-2 text-base font-semibold text-ink">
            @if (toOrder().length) {
              <svg
                lucideTriangleAlert
                class="size-[1.125rem] text-amber-800"
                aria-hidden="true"
              ></svg>
              {{ t().inventory.home.toOrder }}
            } @else {
              <svg
                lucideCircleCheck
                class="size-[1.125rem] text-success-700"
                aria-hidden="true"
              ></svg>
              {{ t().inventory.home.allGood }}
            }
          </h2>
          <a
            routerLink="/inventory"
            [queryParams]="toOrder().length ? { sort: 'need' } : {}"
            class="btn-ghost"
            >{{ t().home.seeAll }}</a
          >
        </div>
        @if (toOrder().length) {
          <ul class="px-5 py-2">
            @for (r of toOrder().slice(0, shown); track r.item.id) {
              <li class="flex items-baseline justify-between gap-3 py-1.5 text-[0.9375rem]">
                <span class="min-w-0">
                  {{ r.item.name }}
                  @if (r.item.unit) {
                    <span class="text-sm text-ink-muted">{{ r.item.unit }}</span>
                  }
                </span>
                <span
                  class="shrink-0 font-bold tabular-nums"
                  [class.text-danger-700]="r.level === 'out'"
                >
                  {{ qty(r.stock?.qty) }}
                  @if (r.stock?.min !== null && r.stock?.min !== undefined) {
                    <span class="font-semibold text-ink-muted"
                      >/ {{ t().inventory.minShort(qty(r.stock?.min)) }}</span
                    >
                  }
                </span>
              </li>
            }
          </ul>
          @if (toOrder().length > shown) {
            <p class="px-5 text-sm text-ink-muted">
              {{ t().inventory.home.andMore(toOrder().length - shown) }}
            </p>
          }
          <div class="px-5 pt-2 pb-4">
            <a class="btn-secondary w-full" target="_blank" rel="noopener" [href]="whatsApp()">
              <svg lucideMessageCircle class="size-[1.125rem]" aria-hidden="true"></svg>
              {{ t().inventory.home.sendOrder }}
              <span class="sr-only">{{ t().inventory.home.newWindow }}</span>
            </a>
          </div>
        } @else {
          <p class="px-5 py-4 text-[0.9375rem] text-ink-muted">
            {{ t().inventory.home.allGoodBody }}
          </p>
        }
        <div class="border-t border-line px-5 py-4">
          <p class="text-[0.9375rem] font-semibold text-ink">{{ t().inventory.home.qbTitle }}</p>
          <p class="mt-0.5 text-sm text-ink-muted">{{ lastImportText() }}</p>
          <a routerLink="/inventory/import" class="btn-primary mt-3 w-full">
            <svg lucideFileSpreadsheet class="size-[1.125rem]" aria-hidden="true"></svg>
            {{ t().inventory.importSalesShort }}
          </a>
        </div>
      </section>
    }
  `,
})
export class InventoryCard {
  private readonly i18n = inject(I18nService);
  private readonly inventory = inject(InventoryService);
  protected readonly t = this.i18n.t;
  protected readonly shown = SHOWN;

  private readonly produce = inject(ProduceService).watchAll();
  private readonly stock = this.inventory.watchStock().stock;
  private readonly lastImport = resource({ loader: () => this.inventory.lastImport() });

  /** Shown once something was entered in the inventory. */
  protected readonly inUse = computed(
    () => (this.stock()?.size ?? 0) > 0 && !!this.produce.items(),
  );

  protected readonly toOrder = computed(() =>
    toOrder(stockRows(this.produce.items() ?? [], this.stock() ?? new Map())),
  );

  protected readonly whatsApp = computed(() => {
    const text = orderText(this.toOrder(), {
      title: this.t().inventory.home.orderTitle,
      line: this.t().inventory.home.orderLine,
    });
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  });

  protected readonly lastImportText = computed(() => {
    if (this.lastImport.isLoading()) return '…';
    const last = this.lastImport.value();
    if (!last) return this.t().inventory.noImportYet;
    return this.t().inventory.home.lastImport(daysAgo(last.at?.toDate?.() ?? null, this.t()));
  });

  protected qty(n: number | null | undefined): string {
    return qtyText(n ?? 0);
  }
}

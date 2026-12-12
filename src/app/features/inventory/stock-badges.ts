import { Component, computed, inject, input } from '@angular/core';
import {
  LucideCheck,
  LucideCircleX,
  LucideClipboardList,
  LucideFileSpreadsheet,
  LucideGift,
  LucidePackagePlus,
  LucidePencil,
  LucideTrash2,
  LucideTriangleAlert,
  LucideUndo2,
} from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';
import type { MoveKind, StockLevel } from '../../core/inventory/inventory';

const PILL =
  'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap';

const LEVEL_CLASSES: Record<StockLevel, string> = {
  ok: 'bg-success-50 text-success-700',
  low: 'bg-amber-50 text-amber-900 ring-1 ring-amber-300',
  out: 'bg-danger-50 text-danger-700',
  none: 'bg-canvas text-ink-muted',
};

/** "Bien" / "Poco" / "Agotado" pill. Icon and word, so it does not rely on colour. */
@Component({
  selector: 'app-stock-level',
  imports: [LucideCheck, LucideCircleX, LucideTriangleAlert],
  template: `
    <span [class]="classes()">
      @switch (level()) {
        @case ('ok') {
          <svg lucideCheck class="size-3.5" aria-hidden="true"></svg>
        }
        @case ('low') {
          <svg lucideTriangleAlert class="size-3.5" aria-hidden="true"></svg>
        }
        @case ('out') {
          <svg lucideCircleX class="size-3.5" aria-hidden="true"></svg>
        }
      }
      {{ t().inventory.levels[level()] }}
    </span>
  `,
})
export class StockLevelBadge {
  protected readonly t = inject(I18nService).t;
  readonly level = input.required<StockLevel>();
  protected readonly classes = computed(() => `${PILL} ${LEVEL_CLASSES[this.level()]}`);
}

const KIND_CLASSES: Record<MoveKind, string> = {
  in: 'bg-success-50 text-success-700',
  sale: 'bg-brand-50 text-brand-800',
  return: 'bg-success-50 text-success-700',
  loss: 'bg-amber-50 text-amber-900',
  gift: 'bg-amber-50 text-amber-900',
  other: 'bg-canvas text-ink',
  count: 'bg-brand-50 text-brand-800',
};

/** What a movement is, as a small pill with its icon. */
@Component({
  selector: 'app-move-kind',
  imports: [
    LucideClipboardList,
    LucideFileSpreadsheet,
    LucideGift,
    LucidePackagePlus,
    LucidePencil,
    LucideTrash2,
    LucideUndo2,
  ],
  template: `
    <span [class]="classes()">
      @switch (kind()) {
        @case ('in') {
          <svg lucidePackagePlus class="size-3.5" aria-hidden="true"></svg>
        }
        @case ('sale') {
          <svg lucideFileSpreadsheet class="size-3.5" aria-hidden="true"></svg>
        }
        @case ('return') {
          <svg lucideUndo2 class="size-3.5" aria-hidden="true"></svg>
        }
        @case ('loss') {
          <svg lucideTrash2 class="size-3.5" aria-hidden="true"></svg>
        }
        @case ('gift') {
          <svg lucideGift class="size-3.5" aria-hidden="true"></svg>
        }
        @case ('count') {
          <svg lucideClipboardList class="size-3.5" aria-hidden="true"></svg>
        }
        @default {
          <svg lucidePencil class="size-3.5" aria-hidden="true"></svg>
        }
      }
      {{ t().inventory.kinds[kind()] }}
    </span>
  `,
})
export class MoveKindBadge {
  protected readonly t = inject(I18nService).t;
  readonly kind = input.required<MoveKind>();
  protected readonly classes = computed(() => `${PILL} ${KIND_CLASSES[this.kind()]}`);
}

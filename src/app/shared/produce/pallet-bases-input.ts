import { Component, computed, inject, input, model } from '@angular/core';
import type { FormValueControl } from '@angular/forms/signals';
import { LucideTag } from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';
import { parseBase } from '../../core/produce/produce';

let nextId = 0;

/** The key of the item's own base, for an item without brands. */
export const ITEM_BASE = '';

/**
 * Cases per layer of a pallet, as typed: one box for the item, or one per brand when it has
 * brands. Works with `[formField]`; the value maps a brand (or `ITEM_BASE`) to the text typed.
 */
@Component({
  selector: 'app-pallet-bases-input',
  imports: [LucideTag],
  template: `
    @if (!brands().length) {
      <label [for]="id + '-item'" class="mb-1.5 block text-sm font-semibold whitespace-nowrap">
        {{ t().produce.form.palletBase }}
      </label>
      <div class="flex items-center gap-2">
        <input
          [id]="id + '-item'"
          type="text"
          inputmode="numeric"
          autocomplete="off"
          maxlength="3"
          class="block h-9 w-20 rounded-lg border bg-white px-3 text-right text-[0.9375rem] text-ink tabular-nums shadow-xs outline-hidden placeholder:text-ink-subtle focus:border-brand-600 focus:ring-3 focus:ring-brand-600/20 pointer-coarse:h-11"
          [class.border-line-strong]="!bad(itemKey)"
          [class.border-danger-600]="bad(itemKey)"
          [attr.aria-invalid]="bad(itemKey) || null"
          [attr.aria-describedby]="id + '-hint'"
          [placeholder]="t().produce.form.palletBasePlaceholder"
          [value]="text(itemKey)"
          (input)="set(itemKey, $any($event.target).value)"
        />
        <span class="text-sm text-ink-muted">{{ t().produce.form.casesPerLayer }}</span>
      </div>
    } @else {
      <fieldset [attr.aria-describedby]="id + '-hint'">
        <legend class="mb-1.5 text-sm font-semibold">
          {{ t().produce.form.palletBase }}
          <span class="font-normal text-ink-muted">({{ t().produce.form.casesPerLayer }})</span>
        </legend>
        <ul class="divide-y divide-line rounded-lg border border-line px-3" role="list">
          @for (b of brands(); track b; let i = $index) {
            <li class="flex min-h-12 items-center justify-between gap-3 py-1.5">
              <label
                [for]="id + '-' + i"
                class="inline-flex min-w-0 items-center gap-2 text-[0.9375rem] text-ink"
              >
                <svg lucideTag class="size-4 shrink-0 text-ink-subtle" aria-hidden="true"></svg>
                <span class="truncate">{{ b }}</span>
                <span class="sr-only">{{ t().produce.form.casesPerLayer }}</span>
              </label>
              <input
                [id]="id + '-' + i"
                type="text"
                inputmode="numeric"
                autocomplete="off"
                maxlength="3"
                class="block h-9 w-20 shrink-0 rounded-lg border bg-white px-3 text-right text-[0.9375rem] text-ink tabular-nums shadow-xs outline-hidden placeholder:text-ink-subtle focus:border-brand-600 focus:ring-3 focus:ring-brand-600/20 pointer-coarse:h-11"
                [class.border-line-strong]="!bad(b)"
                [class.border-danger-600]="bad(b)"
                [attr.aria-invalid]="bad(b) || null"
                [placeholder]="t().produce.form.palletBasePlaceholder"
                [value]="text(b)"
                (input)="set(b, $any($event.target).value)"
              />
            </li>
          }
        </ul>
      </fieldset>
    }
    <p [id]="id + '-hint'" class="mt-1.5 text-sm" aria-live="polite">
      @if (anyBad()) {
        <span class="font-semibold text-danger-700">{{ t().produce.form.palletBaseInvalid }}</span>
      } @else {
        <span class="text-ink-muted">{{ t().produce.form.palletBaseHint }}</span>
      }
    </p>
  `,
})
export class PalletBasesInput implements FormValueControl<Record<string, string>> {
  protected readonly t = inject(I18nService).t;
  protected readonly id = `pallet-base-${nextId++}`;
  protected readonly itemKey = ITEM_BASE;

  readonly value = model<Record<string, string>>({});
  /** The item's brands, as in the form: one box each. */
  readonly brands = input<readonly string[]>([]);

  protected text(key: string): string {
    return this.value()[key] ?? '';
  }

  protected bad(key: string): boolean {
    return Number.isNaN(parseBase(this.text(key)));
  }

  protected readonly anyBad = computed(() => {
    const keys = this.brands().length ? this.brands() : [ITEM_BASE];
    return keys.some((k) => this.bad(k));
  });

  protected set(key: string, text: string): void {
    this.value.update((v) => ({ ...v, [key]: text }));
  }
}

import { Component, computed, inject, input, model } from '@angular/core';
import { LucideMinus, LucidePlus } from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';
import { parseQty, qtyText, roundQty } from '../../core/inventory/inventory';

/**
 * Boxes as − [ 12 ] +: big targets for the phone, and the number can be typed. Holds the text
 * as typed, so "2." can be on its way to "2.5"; empty means not typed.
 */
@Component({
  selector: 'app-qty-stepper',
  imports: [LucideMinus, LucidePlus],
  template: `
    <div
      class="inline-flex h-11 items-stretch overflow-hidden rounded-lg border bg-white focus-within:border-brand-600 focus-within:ring-3 focus-within:ring-brand-600/20"
      [class.border-line-strong]="!invalid()"
      [class.border-danger-600]="invalid()"
    >
      <button
        type="button"
        class="grid w-11 shrink-0 place-items-center bg-canvas text-brand-700 transition-colors hover:bg-brand-50 disabled:text-ink-subtle"
        [attr.aria-label]="t().inventory.less(label())"
        [disabled]="(number() ?? 0) <= min()"
        (click)="step(-1)"
      >
        <svg lucideMinus class="size-4" aria-hidden="true"></svg>
      </button>
      <input
        type="text"
        inputmode="decimal"
        autocomplete="off"
        class="w-14 min-w-0 border-x border-line bg-white text-center text-base font-bold text-ink tabular-nums outline-hidden placeholder:font-normal placeholder:text-ink-subtle"
        [attr.aria-label]="label()"
        [attr.aria-invalid]="invalid() || null"
        [placeholder]="placeholder()"
        [value]="value()"
        (input)="value.set($any($event.target).value)"
      />
      <button
        type="button"
        class="grid w-11 shrink-0 place-items-center bg-canvas text-brand-700 transition-colors hover:bg-brand-50"
        [attr.aria-label]="t().inventory.more(label())"
        (click)="step(1)"
      >
        <svg lucidePlus class="size-4" aria-hidden="true"></svg>
      </button>
    </div>
  `,
})
export class QtyStepper {
  protected readonly t = inject(I18nService).t;
  readonly value = model('');
  readonly label = input.required<string>();
  readonly min = input(0);
  readonly placeholder = input('');
  /** Number typed; null when empty, NaN when it is not a number. */
  protected readonly number = computed(() => parseQty(this.value()));
  protected readonly invalid = computed(() => {
    const n = this.number();
    return n !== null && (Number.isNaN(n) || n < this.min());
  });

  protected step(by: number): void {
    const n = this.number();
    const base = n === null || Number.isNaN(n) ? 0 : n;
    this.value.set(qtyText(Math.max(this.min(), roundQty(base + by))));
  }
}

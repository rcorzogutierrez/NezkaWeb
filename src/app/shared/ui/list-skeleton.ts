import { Component, computed, input } from '@angular/core';

/**
 * Placeholder rows shown while a list loads, shaped like the list so nothing jumps when the
 * data arrives. It only shows after 0.3 s (fast loads never flash), pulses unless reduced
 * motion is asked for, and says what is loading where the paginator will be.
 */
@Component({
  selector: 'app-list-skeleton',
  template: `
    <p class="sr-only" role="status">{{ label() }}</p>
    <div class="skeleton-delay" aria-hidden="true">
      <ul class="divide-y divide-line">
        @for (w of widths(); track $index) {
          <li class="flex items-start gap-3 px-4 py-4 sm:items-center sm:gap-4 sm:px-5 sm:py-3">
            @if (check()) {
              <span class="skeleton-soft mt-0.5 size-5 shrink-0 sm:mt-0 sm:size-4"></span>
            }
            @if (photo()) {
              <span class="skeleton-soft size-14 shrink-0 rounded-lg"></span>
            }
            <div class="min-w-0 flex-1 space-y-2.5 sm:space-y-2 sm:py-0.5">
              <div class="flex justify-between gap-3">
                <div class="skeleton h-3.5 sm:max-w-72" [style.width.%]="w[0]"></div>
                <div class="skeleton h-3.5 w-16 sm:hidden"></div>
              </div>
              <div class="skeleton-soft h-3 sm:max-w-96" [style.width.%]="w[1]"></div>
              @if (badge()) {
                <div class="skeleton-soft h-5 w-16 rounded-full sm:hidden"></div>
              }
            </div>
            @if (badge()) {
              <span class="skeleton-soft h-6 w-16 shrink-0 rounded-full max-sm:hidden"></span>
            }
            <span class="skeleton h-3.5 w-20 shrink-0 max-sm:hidden"></span>
          </li>
        }
      </ul>
      <p class="border-t border-line px-4 py-3.5 text-sm text-ink-muted sm:px-5">{{ label() }}</p>
    </div>
  `,
  host: { class: 'block', 'aria-busy': 'true' },
})
export class ListSkeleton {
  /** What is loading, e.g. "Cargando facturas…". Shown and announced. */
  readonly label = input.required<string>();
  readonly rows = input(8);
  /** A checkbox at the start of each row. */
  readonly check = input(false);
  /** A product photo at the start of each row. */
  readonly photo = input(false);
  /** A status pill in each row. */
  readonly badge = input(false);

  protected readonly widths = computed(() =>
    Array.from({ length: this.rows() }, (_, i) => [
      WIDTHS[i % WIDTHS.length][0],
      WIDTHS[i % WIDTHS.length][1],
    ]),
  );
}

/** Line widths in %, varied so the rows read as text, not as a grid. */
const WIDTHS = [
  [44, 64],
  [36, 72],
  [52, 56],
  [40, 60],
  [48, 68],
  [34, 58],
  [46, 62],
  [38, 70],
] as const;

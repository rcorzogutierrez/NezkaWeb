import { Component, computed, inject, input, model } from '@angular/core';
import { LucideChevronLeft, LucideChevronRight } from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';

/** Rows per page the person can choose; the first one is the default. */
export const PAGE_SIZES = [25, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = PAGE_SIZES[0];

/** A page size from the URL or a control, or the default when it is not one of PAGE_SIZES. */
export function pageSizeOf(value: unknown): number {
  const n = Number(value);
  return (PAGE_SIZES as readonly number[]).includes(n) ? n : DEFAULT_PAGE_SIZE;
}

/** A page number from the URL or a control: a whole number from 1 (anything else is 1). */
export function pageOf(value: unknown): number {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 1 ? n : 1;
}

export function pageCount(total: number, size: number): number {
  return Math.max(1, Math.ceil(total / size));
}

/** The page kept inside 1..last page, so a filter that shortens the list never shows nothing. */
export function clampPage(page: number, total: number, size: number): number {
  return Math.min(pageOf(page), pageCount(total, size));
}

/** The rows of one page. */
export function pageSlice<T>(list: readonly T[], page: number, size: number): readonly T[] {
  const start = (clampPage(page, list.length, size) - 1) * size;
  return list.slice(start, start + size);
}

/**
 * The page buttons to show: always the first and last pages and the ones around the current
 * one, with `null` for a gap ("…"). Never more than seven entries, so it fits on one line.
 */
export function pageWindow(page: number, pages: number): (number | null)[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const shown = new Set([1, pages, page - 1, page, page + 1]);
  if (page <= 4) [2, 3, 4, 5].forEach((n) => shown.add(n));
  if (page >= pages - 3) [pages - 4, pages - 3, pages - 2, pages - 1].forEach((n) => shown.add(n));
  const sorted = [...shown].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  const out: (number | null)[] = [];
  for (const n of sorted) {
    const prev = out.at(-1);
    if (typeof prev === 'number' && n - prev > 1) out.push(null);
    out.push(n);
  }
  return out;
}

/**
 * Page controls under a list: "26–50 of 312", previous/next, page numbers (on wider screens)
 * and rows per page. Hidden when everything fits on the smallest page.
 * After a page change it moves focus to `focusTarget` (the list), so keyboard and screen reader
 * users start reading the new page from the top.
 */
@Component({
  selector: 'app-paginator',
  imports: [LucideChevronLeft, LucideChevronRight],
  host: { class: 'block empty:hidden' },
  template: `
    @if (total() > sizes[0]) {
      <nav
        class="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-line px-4 py-3 sm:px-5"
        [attr.aria-label]="t().pager.label"
      >
        <p class="mr-auto text-sm text-ink-muted tabular-nums">
          {{ t().pager.range(from(), to(), total()) }}
        </p>

        <div class="flex items-center gap-1 max-sm:order-last max-sm:w-full max-sm:justify-between">
          <button
            type="button"
            class="btn-icon disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent max-sm:border max-sm:border-line-strong"
            [disabled]="current() === 1"
            [attr.aria-label]="t().pager.previous"
            [title]="t().pager.previous"
            (click)="go(current() - 1)"
          >
            <svg lucideChevronLeft class="size-5" aria-hidden="true"></svg>
          </button>

          <ul class="flex items-center gap-1 max-sm:hidden">
            @for (n of window(); track $index) {
              <li>
                @if (n === null) {
                  <span class="grid w-6 place-items-center text-ink-subtle" aria-hidden="true"
                    >…</span
                  >
                } @else {
                  <button
                    type="button"
                    class="grid h-10 min-w-10 place-items-center rounded-lg px-2 text-sm font-semibold tabular-nums transition-colors duration-150 pointer-coarse:h-11 pointer-coarse:min-w-11"
                    [class]="
                      n === current()
                        ? 'bg-brand-600 text-white'
                        : 'text-ink-muted hover:bg-canvas hover:text-ink'
                    "
                    [attr.aria-current]="n === current() ? 'page' : null"
                    [attr.aria-label]="t().pager.page(n)"
                    (click)="go(n)"
                  >
                    {{ n }}
                  </button>
                }
              </li>
            }
          </ul>
          <p class="text-sm font-semibold text-ink tabular-nums sm:hidden">
            {{ t().pager.pageOf(current(), pages()) }}
          </p>

          <button
            type="button"
            class="btn-icon disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent max-sm:border max-sm:border-line-strong"
            [disabled]="current() === pages()"
            [attr.aria-label]="t().pager.next"
            [title]="t().pager.next"
            (click)="go(current() + 1)"
          >
            <svg lucideChevronRight class="size-5" aria-hidden="true"></svg>
          </button>
        </div>

        <label class="flex items-center gap-2 text-sm text-ink-muted">
          {{ t().pager.perPage }}
          <select
            class="h-10 rounded-lg border border-line-strong bg-white pr-8 pl-3 text-sm font-medium text-ink focus:border-brand-600 focus:ring-3 focus:ring-brand-600/20 focus:outline-hidden pointer-coarse:h-11"
            (change)="resize($any($event.target).value)"
          >
            @for (s of sizes; track s) {
              <option [value]="s" [selected]="s === size()">{{ s }}</option>
            }
          </select>
        </label>
      </nav>
    }
  `,
})
export class Paginator {
  protected readonly t = inject(I18nService).t;
  protected readonly sizes = PAGE_SIZES;

  /** How many rows the whole (filtered) list has. */
  readonly total = input.required<number>();
  readonly page = model(1);
  readonly size = model<number>(DEFAULT_PAGE_SIZE);
  /** Where focus goes after a page change: the list, with tabindex="-1". */
  readonly focusTarget = input<HTMLElement>();

  protected readonly pages = computed(() => pageCount(this.total(), this.size()));
  protected readonly current = computed(() => clampPage(this.page(), this.total(), this.size()));
  protected readonly from = computed(() => (this.current() - 1) * this.size() + 1);
  protected readonly to = computed(() => Math.min(this.total(), this.current() * this.size()));
  protected readonly window = computed(() => pageWindow(this.current(), this.pages()));

  protected go(page: number): void {
    const next = clampPage(page, this.total(), this.size());
    if (next === this.current()) return;
    this.page.set(next);
    this.moveFocus();
  }

  /** A new page size keeps the first row of the current page in view. */
  protected resize(value: string): void {
    const size = pageSizeOf(value);
    const first = this.from();
    this.size.set(size);
    this.page.set(Math.ceil(first / size));
  }

  private moveFocus(): void {
    const target = this.focusTarget();
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView?.({ block: 'start' });
  }
}

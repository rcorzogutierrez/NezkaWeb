import { Component, input } from '@angular/core';
import { LucideSearchX } from '@lucide/angular';

/**
 * What a list shows when it has nothing to show.
 * - `empty`: nothing exists yet. A blue icon (projected with the `icon` attribute), a heading,
 *   one line (`body`) on what to do and the action that does it (projected with the `actions` attribute).
 * - `no-match`: the search or filters found nothing. A grey "search" icon, the heading says
 *   what was searched, and the action clears it. Announced to screen readers.
 * Load errors are not empty states: they keep using `app-form-alert`.
 */
@Component({
  selector: 'app-empty-state',
  imports: [LucideSearchX],
  template: `
    <div
      class="px-6 text-center"
      [class]="kind() === 'empty' ? 'py-14' : 'py-12'"
      [attr.role]="kind() === 'no-match' ? 'status' : null"
    >
      <span
        class="mx-auto grid size-12 place-items-center rounded-full"
        [class]="kind() === 'empty' ? 'bg-brand-50 text-brand-600' : 'bg-canvas text-ink-muted'"
      >
        @if (kind() === 'no-match') {
          <svg lucideSearchX class="size-6" aria-hidden="true"></svg>
        } @else {
          <ng-content select="[icon]" />
        }
      </span>
      <h2 class="mt-4 text-lg font-semibold text-balance text-ink">{{ heading() }}</h2>
      @if (body(); as text) {
        <p class="mx-auto mt-1.5 max-w-[46ch] text-[0.9375rem] leading-relaxed text-ink-muted">
          {{ text }}
        </p>
      }
      <div
        class="flex flex-wrap justify-center gap-3 *:justify-center not-has-[*]:hidden max-sm:flex-col"
        [class]="kind() === 'empty' ? 'mt-6' : 'mt-4'"
      >
        <ng-content select="[actions]" />
      </div>
    </div>
  `,
  host: { class: 'block' },
})
export class EmptyState {
  readonly kind = input<'empty' | 'no-match'>('empty');
  readonly heading = input.required<string>();
  /** One line on what to do next. */
  readonly body = input<string>();
}

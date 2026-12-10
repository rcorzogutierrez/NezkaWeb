import { Component, computed, inject, input } from '@angular/core';
import { LucideTriangleAlert, LucideWeight } from '@lucide/angular';
import type { EstimateLine } from '../../core/estimates/estimate';
import { type WeightLine, weightTotals } from '../../core/estimates/weight';
import { I18nService } from '../../core/i18n/i18n.service';

type SummaryLine = WeightLine & Pick<EstimateLine, 'boxes' | 'ref' | 'description'>;

/**
 * Net weight of an estimate's or invoice's goods in kilograms and pounds, worked out from each
 * line's size × pack × boxes, with the lines that have no weight listed so the total is not
 * taken as complete.
 */
@Component({
  selector: 'app-weight-summary',
  imports: [LucideWeight, LucideTriangleAlert],
  template: `
    <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <p class="flex items-center gap-2 text-xs font-bold tracking-wide text-ink-muted uppercase">
        <svg lucideWeight class="size-4" aria-hidden="true"></svg>
        {{ t().weight.title }}
      </p>
      <p class="text-xl font-bold text-brand-700 tabular-nums">
        {{ format(totals().kg) }} kg
        <span class="text-ink-muted" aria-hidden="true">·</span>
        {{ format(totals().lb) }} lb
      </p>
    </div>
    <p class="mt-1 text-sm text-ink-muted">{{ t().weight.hint }}</p>
    @if (totals().missing.length) {
      <div class="mt-2 flex gap-2 rounded-lg bg-danger-50 px-3 py-2.5 text-sm text-danger-700">
        <svg lucideTriangleAlert class="mt-0.5 size-4 shrink-0" aria-hidden="true"></svg>
        <div>
          <p class="font-semibold">{{ t().weight.missing(totals().missing.length) }}</p>
          <ul class="mt-1 list-disc pl-4">
            @for (m of totals().missing; track $index) {
              <li>{{ m.ref ? m.ref + ' · ' : '' }}{{ m.description }}</li>
            }
          </ul>
        </div>
      </div>
    }
  `,
  host: { class: 'block' },
})
export class WeightSummary {
  readonly lines = input.required<readonly SummaryLine[]>();
  protected readonly t = inject(I18nService).t;
  protected readonly totals = computed(() => weightTotals(this.lines()));
  protected format(n: number): string {
    return n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }
}

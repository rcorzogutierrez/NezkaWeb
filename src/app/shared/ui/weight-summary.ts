import { Component, computed, inject, input } from '@angular/core';
import { LucideInfo, LucideTriangleAlert, LucideWeight } from '@lucide/angular';
import type { EstimateLine } from '../../core/estimates/estimate';
import { type WeightLine, weightTotals } from '../../core/estimates/weight';
import { I18nService } from '../../core/i18n/i18n.service';

type SummaryLine = WeightLine & Pick<EstimateLine, 'boxes' | 'ref' | 'description'>;

/**
 * Volume (cube) of the boxes, and gross weight (boxes with their cartons, what customs asks for) and net weight (contents) of an
 * estimate's or invoice's goods, in kilograms and pounds. Each total is kept apart: a product
 * without a gross weight is listed in red, never filled in with its contents.
 */
@Component({
  selector: 'app-weight-summary',
  imports: [LucideWeight, LucideTriangleAlert, LucideInfo],
  template: `
    <p class="flex items-center gap-2 text-xs font-bold tracking-wide text-ink-muted uppercase">
      <svg lucideWeight class="size-4" aria-hidden="true"></svg>
      {{ t().weight.title }}
    </p>
    <dl class="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-3">
      <div>
        <dt class="text-sm font-semibold text-ink">{{ t().weight.gross }}</dt>
        <dd class="text-xl font-bold text-brand-700 tabular-nums">
          {{ format(totals().gross.kg) }} kg
          <span class="text-ink-muted" aria-hidden="true">·</span>
          {{ format(totals().gross.lb) }} lb
        </dd>
        <dd class="text-sm text-ink-muted">{{ t().weight.grossHint }}</dd>
      </div>
      <div>
        <dt class="text-sm font-semibold text-ink">{{ t().weight.net }}</dt>
        <dd class="text-xl font-bold text-ink tabular-nums">
          {{ format(totals().net.kg) }} kg
          <span class="text-ink-muted" aria-hidden="true">·</span>
          {{ format(totals().net.lb) }} lb
        </dd>
        <dd class="text-sm text-ink-muted">{{ t().weight.netHint }}</dd>
      </div>
      <div>
        <dt class="text-sm font-semibold text-ink">{{ t().boxSize.total }}</dt>
        <dd class="text-xl font-bold text-ink tabular-nums">
          {{ format(totals().volume.m3, 2) }} m³
          <span class="text-ink-muted" aria-hidden="true">·</span>
          {{ format(totals().volume.ft3) }} ft³
        </dd>
        <dd class="text-sm text-ink-muted">{{ t().boxSize.totalHint }}</dd>
      </div>
    </dl>
    @if (totals().gross.missing; as missing) {
      @if (missing.length) {
        <div class="mt-2 flex gap-2 rounded-lg bg-danger-50 px-3 py-2.5 text-sm text-danger-700">
          <svg lucideTriangleAlert class="mt-0.5 size-4 shrink-0" aria-hidden="true"></svg>
          <div>
            <p class="font-semibold">{{ t().weight.missingGross(missing.length) }}</p>
            <ul class="mt-1 list-disc pl-4">
              @for (m of missing; track $index) {
                <li>{{ m.ref ? m.ref + ' · ' : '' }}{{ m.description }}</li>
              }
            </ul>
          </div>
        </div>
      }
    }
    @if (totals().net.missing; as missing) {
      @if (missing.length) {
        <div class="mt-2 flex gap-2 rounded-lg bg-canvas px-3 py-2.5 text-sm text-ink">
          <svg lucideInfo class="mt-0.5 size-4 shrink-0" aria-hidden="true"></svg>
          <div>
            <p class="font-semibold">{{ t().weight.missingNet(missing.length) }}</p>
            <ul class="mt-1 list-disc pl-4">
              @for (m of missing; track $index) {
                <li>{{ m.ref ? m.ref + ' · ' : '' }}{{ m.description }}</li>
              }
            </ul>
          </div>
        </div>
      }
    }
    @if (totals().volume.missing; as missing) {
      @if (missing.length) {
        <div class="mt-2 flex gap-2 rounded-lg bg-canvas px-3 py-2.5 text-sm text-ink">
          <svg lucideInfo class="mt-0.5 size-4 shrink-0" aria-hidden="true"></svg>
          <div>
            <p class="font-semibold">{{ t().boxSize.missing(missing.length) }}</p>
            <ul class="mt-1 list-disc pl-4">
              @for (m of missing; track $index) {
                <li>{{ m.ref ? m.ref + ' · ' : '' }}{{ m.description }}</li>
              }
            </ul>
          </div>
        </div>
      }
    }
  `,
  host: { class: 'block' },
})
export class WeightSummary {
  readonly lines = input.required<readonly SummaryLine[]>();
  protected readonly t = inject(I18nService).t;
  protected readonly totals = computed(() => weightTotals(this.lines()));
  protected format(n: number, digits = 1): string {
    return n.toLocaleString('en-US', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  }
}

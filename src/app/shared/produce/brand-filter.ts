import { Component, computed, inject, input, model } from '@angular/core';
import { LucideTag } from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';
import { NO_BRAND, type Produce, brandsInUse } from '../../core/produce/produce';

let nextId = 0;

/** "Marca: todas / Chiquita (3) / … / Sin marca (9)": filters a list of fresh items by brand. */
@Component({
  selector: 'app-brand-filter',
  imports: [LucideTag],
  template: `
    <label [for]="id" class="sr-only">{{ t().brands.filter }}</label>
    <svg
      lucideTag
      class="pointer-events-none absolute top-1/2 left-3.5 size-[1.125rem] -translate-y-1/2"
      [class.text-brand-700]="!!value()"
      [class.text-ink-muted]="!value()"
      aria-hidden="true"
    ></svg>
    <select
      [id]="id"
      class="block h-11 w-full rounded-lg border bg-white pr-9 pl-10 text-[0.9375rem] font-semibold text-ink outline-hidden focus:border-brand-600 focus:ring-3 focus:ring-brand-600/20"
      [class.border-line-strong]="!value()"
      [class.border-brand-600]="!!value()"
      [class.bg-brand-50]="!!value()"
      [value]="value() ?? ''"
      (change)="value.set($any($event.target).value || null)"
    >
      <option value="" [selected]="!value()">{{ t().brands.filterAll }}</option>
      @for (b of brands(); track b.name) {
        <option [value]="b.name" [selected]="value() === b.name">
          {{ b.name }} ({{ b.count }})
        </option>
      }
      <option [value]="noBrand" [selected]="value() === noBrand">
        {{ t().brands.filterNone }} ({{ withoutBrand() }})
      </option>
    </select>
  `,
  host: { class: 'relative block min-w-0' },
})
export class BrandFilter {
  protected readonly t = inject(I18nService).t;
  protected readonly id = `brand-filter-${++nextId}`;
  protected readonly noBrand = NO_BRAND;
  readonly items = input.required<readonly Produce[]>();
  /** The brand, NO_BRAND for items without one, or null for all. */
  readonly value = model<string | null>(null);
  protected readonly brands = computed(() => brandsInUse(this.items()));
  protected readonly withoutBrand = computed(
    () => this.items().filter((p) => !p.brands.length).length,
  );
}

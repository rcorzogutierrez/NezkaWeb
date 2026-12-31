import { Component, inject, input, model } from '@angular/core';
import type { FormValueControl } from '@angular/forms/signals';
import { LucideTag } from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';
import { PRODUCE_MAX } from '../../core/produce/produce';

let nextId = 0;

/**
 * The note on the list, one box per brand ("California", "Canada"): the list shows them
 * together. Works with `[formField]`; the value maps a brand to the text typed.
 */
@Component({
  selector: 'app-brand-notes-input',
  imports: [LucideTag],
  template: `
    <fieldset [attr.aria-describedby]="id + '-hint'">
      <legend class="mb-1.5 text-sm font-semibold">
        {{ t().produce.form.note }}
        <span class="font-normal text-ink-muted">({{ t().produce.form.byBrand }})</span>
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
              <span class="sr-only">{{ t().produce.form.note }}</span>
            </label>
            <input
              [id]="id + '-' + i"
              type="text"
              autocomplete="off"
              [maxLength]="maxNote"
              class="block h-9 w-32 shrink-0 rounded-lg border border-line-strong bg-white px-3 text-[0.9375rem] text-ink shadow-xs outline-hidden placeholder:text-ink-subtle focus:border-brand-600 focus:ring-3 focus:ring-brand-600/20 sm:w-40 pointer-coarse:h-11"
              [placeholder]="t().produce.form.notePlaceholder"
              [value]="value()[b] ?? ''"
              (input)="set(b, $any($event.target).value)"
            />
          </li>
        }
      </ul>
      <p [id]="id + '-hint'" class="mt-1.5 text-sm text-ink-muted">
        {{ preview() ? t().produce.form.byBrandPreview(preview()) : t().produce.form.byBrandHint }}
      </p>
    </fieldset>
  `,
})
export class BrandNotesInput implements FormValueControl<Record<string, string>> {
  protected readonly t = inject(I18nService).t;
  protected readonly id = `brand-note-${nextId++}`;
  protected readonly maxNote = PRODUCE_MAX.note;

  readonly value = model<Record<string, string>>({});
  /** The item's brands, as in the form: one box each. */
  readonly brands = input<readonly string[]>([]);
  /** How the list shows the item with these notes ("Lettuce Iceberg (California / Canada)"). */
  readonly preview = input('');

  protected set(brand: string, text: string): void {
    this.value.update((v) => ({ ...v, [brand]: text }));
  }
}

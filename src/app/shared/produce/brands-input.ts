import { Component, computed, inject, input, model, output, signal } from '@angular/core';
import type { FormValueControl } from '@angular/forms/signals';
import { LucidePlus, LucideX } from '@lucide/angular';
import { fold } from '../../core/clients/client';
import { I18nService } from '../../core/i18n/i18n.service';
import { type BrandUse, PRODUCE_MAX, cleanBrands, sameBrand } from '../../core/produce/produce';

let nextId = 0;

/**
 * The brands of an item in its form: chips, and a box that suggests the brands already in use
 * as one types (Enter or a click adds; a new name is created). Works with `[formField]`.
 */
@Component({
  selector: 'app-brands-input',
  imports: [LucidePlus, LucideX],
  template: `
    <label [for]="id" class="mb-1.5 block text-sm font-semibold text-ink">{{ label() }}</label>
    <div class="relative">
      <div
        class="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-line-strong bg-white px-1.5 py-1 focus-within:border-brand-600 focus-within:ring-3 focus-within:ring-brand-600/20 pointer-coarse:min-h-11"
      >
        @for (b of value(); track b) {
          <span
            class="inline-flex h-7 items-center gap-1 rounded-md bg-brand-50 pl-2.5 text-sm font-semibold text-brand-900"
          >
            {{ b }}
            <button
              type="button"
              class="grid h-7 w-7 place-items-center rounded-md text-brand-700 hover:bg-brand-100 pointer-coarse:h-9 pointer-coarse:w-9"
              [attr.aria-label]="t().brands.remove(b)"
              (click)="remove(b)"
            >
              <svg lucideX class="size-3.5" aria-hidden="true"></svg>
            </button>
          </span>
        }
        <input
          [id]="id"
          type="text"
          role="combobox"
          autocomplete="off"
          spellcheck="false"
          aria-autocomplete="list"
          class="h-7 min-w-32 flex-1 border-0 bg-transparent px-1.5 text-[0.9375rem] text-ink outline-hidden placeholder:text-ink-subtle"
          [attr.aria-expanded]="open()"
          [attr.aria-controls]="listId"
          [attr.aria-activedescendant]="open() && active() >= 0 ? listId + '-' + active() : null"
          [attr.aria-describedby]="hintId"
          [maxLength]="brandMax"
          [placeholder]="value().length ? '' : placeholder()"
          [disabled]="full()"
          [value]="query()"
          (input)="type($any($event.target).value)"
          (focus)="open.set(true)"
          (blur)="onBlur()"
          (keydown)="onKey($event)"
        />
      </div>
      <!-- Mouse users pick from the list; the keyboard moves with the arrows and Enter. -->
      <ul
        [id]="listId"
        role="listbox"
        [attr.aria-label]="t().brands.inUse"
        class="absolute top-full left-0 z-20 mt-1 max-h-64 w-72 overflow-y-auto rounded-xl border border-line-strong bg-white p-1.5 shadow-panel"
        [class.hidden]="!open() || !suggestions().length"
        (mousedown)="$event.preventDefault()"
      >
        @for (s of suggestions(); track s.key; let i = $index) {
          <!-- Combobox options: the input keeps focus and handles the keys (aria-activedescendant). -->
          <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -->
          <li
            [id]="listId + '-' + i"
            role="option"
            [attr.aria-selected]="active() === i"
            class="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg px-2.5 text-[0.9375rem] text-ink aria-selected:bg-brand-50 pointer-coarse:min-h-11"
            [class.font-semibold]="s.create"
            [class.text-brand-700]="s.create"
            (click)="add(s.name)"
          >
            @if (s.create) {
              <svg lucidePlus class="size-4 shrink-0" aria-hidden="true"></svg>
              <span class="min-w-0 truncate">{{ t().brands.create(s.name) }}</span>
            } @else {
              <span class="min-w-0 flex-1 truncate">{{ s.name }}</span>
              <span class="shrink-0 text-sm text-ink-muted tabular-nums">{{ s.count }}</span>
            }
          </li>
        }
      </ul>
    </div>
    <p [id]="hintId" class="mt-1.5 text-sm text-ink-muted">
      {{ full() ? t().brands.full(maxBrands) : hint() }}
    </p>
  `,
  host: { class: 'block' },
})
export class BrandsInput implements FormValueControl<string[]> {
  protected readonly t = inject(I18nService).t;
  protected readonly id = `brands-input-${++nextId}`;
  protected readonly listId = `${this.id}-list`;
  protected readonly hintId = `${this.id}-hint`;
  protected readonly brandMax = PRODUCE_MAX.brand;
  protected readonly maxBrands = PRODUCE_MAX.brands;

  readonly value = model<string[]>([]);
  readonly touch = output<void>();
  readonly label = input.required<string>();
  readonly hint = input('');
  readonly placeholder = input('');
  /** Brands in use on every item, to suggest. */
  readonly known = input<readonly BrandUse[]>([]);

  protected readonly query = signal('');
  protected readonly open = signal(false);
  protected readonly active = signal(-1);
  protected readonly full = computed(() => this.value().length >= PRODUCE_MAX.brands);

  protected readonly suggestions = computed(() => {
    const typed = this.query().replace(/\s+/g, ' ').trim();
    const q = fold(typed);
    const mine = this.value();
    const list: { key: string; name: string; count: number; create: boolean }[] = this.known()
      .filter((b) => !mine.some((m) => sameBrand(m, b.name)) && (!q || fold(b.name).includes(q)))
      .map((b) => ({ key: b.name, name: b.name, count: b.count, create: false }));
    const exists =
      this.known().some((b) => sameBrand(b.name, typed)) || mine.some((m) => sameBrand(m, typed));
    if (typed && !exists) list.push({ key: '+' + typed, name: typed, count: 0, create: true });
    return list;
  });

  protected type(text: string): void {
    this.query.set(text);
    this.open.set(true);
    this.active.set(text.trim() ? 0 : -1);
  }

  protected add(name: string): void {
    this.value.set(cleanBrands([...this.value(), name]));
    this.query.set('');
    this.active.set(-1);
  }

  protected remove(name: string): void {
    this.value.set(this.value().filter((b) => b !== name));
  }

  protected onBlur(): void {
    this.open.set(false);
    this.touch.emit();
  }

  protected onKey(event: KeyboardEvent): void {
    const n = this.suggestions().length;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.open.set(true);
        if (n) this.active.set((this.active() + 1) % n);
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (n) this.active.set((this.active() - 1 + n) % n);
        break;
      case 'Enter': {
        const pick = this.suggestions()[this.active()];
        const typed = this.query().trim();
        if (!pick && !typed) return;
        event.preventDefault();
        this.add(pick ? pick.name : typed);
        break;
      }
      case 'Escape':
        if (this.open()) {
          event.preventDefault();
          event.stopPropagation();
          this.open.set(false);
        }
        break;
      case 'Backspace':
        if (!this.query() && this.value().length) this.value.set(this.value().slice(0, -1));
        break;
    }
  }
}

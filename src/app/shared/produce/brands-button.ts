import { Component, computed, inject, input, output } from '@angular/core';
import { LucidePencil, LucidePlus, LucideTag } from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';

/**
 * The brands of an item where it is shown, as a button that opens the brand picker: "Chiquita,
 * Del Monte ✎", or "+ Marca" while it has none.
 */
@Component({
  selector: 'app-brands-button',
  imports: [LucidePencil, LucidePlus, LucideTag],
  template: `
    @if (brands().length) {
      <button
        #btn
        type="button"
        class="group/brand -mx-1.5 inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-md px-1.5 text-left text-sm text-ink-muted transition-colors hover:bg-canvas hover:text-ink pointer-coarse:min-h-11"
        [attr.aria-label]="t().brands.editOf(item(), text())"
        [title]="text()"
        aria-haspopup="dialog"
        (click)="pick.emit(btn)"
      >
        @if (icon()) {
          <svg lucideTag class="size-3.5 shrink-0 text-ink-subtle" aria-hidden="true"></svg>
        }
        <span class="min-w-0 truncate">{{ text() }}</span>
        <svg
          lucidePencil
          class="size-3.5 shrink-0 text-ink-subtle group-hover/brand:text-brand-700"
          aria-hidden="true"
        ></svg>
      </button>
    } @else {
      <button
        #btn
        type="button"
        class="link -mx-1.5 inline-flex min-h-7 items-center gap-1 px-1.5 text-sm font-semibold pointer-coarse:min-h-11"
        [attr.aria-label]="t().brands.addOf(item())"
        aria-haspopup="dialog"
        (click)="pick.emit(btn)"
      >
        <svg lucidePlus class="size-3.5 shrink-0" aria-hidden="true"></svg>
        {{ t().brands.add }}
      </button>
    }
  `,
  host: { class: 'flex max-w-full min-w-0' },
})
export class BrandsButton {
  protected readonly t = inject(I18nService).t;
  readonly brands = input.required<readonly string[]>();
  /** The item's name, for screen readers. */
  readonly item = input.required<string>();
  /** A tag before the brands, where they sit under the name. */
  readonly icon = input(true);
  readonly pick = output<HTMLElement>();
  protected readonly text = computed(() => this.brands().join(', '));
}

import {
  Component,
  type ElementRef,
  computed,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  LucideCheck,
  LucideLoaderCircle,
  LucidePlus,
  LucideSearch,
  LucideX,
} from '@lucide/angular';
import { fold } from '../../core/clients/client';
import { I18nService } from '../../core/i18n/i18n.service';
import {
  PRODUCE_MAX,
  type Produce,
  brandsInUse,
  produceName,
  sameBrand,
} from '../../core/produce/produce';
import { ProduceService } from '../../core/produce/produce.service';
import { FormAlert } from '../ui/form-alert';

/** Room the picker needs under (or over) the button that opened it, in pixels. */
const PANEL_W = 320;
const PANEL_H = 420;

/**
 * The brands of one fresh item, chosen right where the item is shown (Prices, Inventory, the
 * count): a tap adds or removes a brand and saves it, and typing a new name creates it. On a
 * phone it is a panel from the bottom; on a wide screen it opens next to the button.
 */
@Component({
  selector: 'app-brand-picker',
  imports: [LucideCheck, LucideLoaderCircle, LucidePlus, LucideSearch, LucideX, FormAlert],
  template: `
    <!-- A click on the backdrop closes it; keyboard users have Esc and the button. -->
    <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -->
    <dialog
      #dialog
      aria-labelledby="brand-picker-title"
      class="m-0 mt-auto max-h-[85dvh] w-full max-w-none rounded-t-[1.25rem] bg-white p-0 text-ink backdrop:bg-brand-900/55 open:flex open:flex-col sm:fixed sm:mt-0 sm:max-h-[26rem] sm:w-80 sm:rounded-xl sm:border sm:border-line-strong sm:shadow-panel sm:backdrop:bg-transparent"
      [style.top.px]="top()"
      [style.left.px]="left()"
      [style.right]="top() === null ? null : 'auto'"
      [style.bottom]="top() === null ? null : 'auto'"
      (click)="onDialogClick($event)"
      (close)="onClose()"
    >
      @if (item(); as p) {
        <div
          class="flex items-center justify-between gap-3 border-b border-line py-2 pr-2 pl-5 sm:pl-4"
        >
          <div class="min-w-0">
            <h2 id="brand-picker-title" class="text-lg font-bold sm:text-base">
              {{ t().brands.pickerTitle }}
            </h2>
            <p class="truncate text-sm text-ink-muted">{{ label(p) }}</p>
          </div>
          <div class="flex shrink-0 items-center gap-1">
            @if (saving()) {
              <svg
                lucideLoaderCircle
                class="size-4 animate-spin text-ink-muted"
                aria-hidden="true"
              ></svg>
            }
            <button
              type="button"
              class="btn-icon text-ink"
              [attr.aria-label]="t().brands.close"
              (click)="close()"
            >
              <svg lucideX class="size-5" aria-hidden="true"></svg>
            </button>
          </div>
        </div>
        <div class="px-5 pt-3 sm:px-3">
          <label for="brand-picker-search" class="sr-only">{{ t().brands.search }}</label>
          <div class="relative">
            <svg
              lucideSearch
              class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-subtle"
              aria-hidden="true"
            ></svg>
            <input
              #search
              id="brand-picker-search"
              type="text"
              autocomplete="off"
              spellcheck="false"
              enterkeyhint="done"
              class="block h-11 w-full rounded-lg border border-line-strong bg-white pr-3 pl-9 text-base text-ink outline-hidden placeholder:text-ink-muted focus:border-brand-600 focus:ring-3 focus:ring-brand-600/20 sm:h-9 sm:text-[0.9375rem]"
              [maxLength]="maxLength"
              [placeholder]="t().brands.search"
              [value]="query()"
              (input)="query.set($any($event.target).value)"
              (keydown.enter)="onEnter($event)"
            />
          </div>
        </div>
        <div aria-live="polite" class="px-5 pt-2 empty:hidden sm:px-3">
          @if (failed()) {
            <app-form-alert>{{ t().brands.saveFailed }}</app-form-alert>
          } @else if (full()) {
            <app-form-alert tone="info">{{ t().brands.full(maxBrands) }}</app-form-alert>
          }
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto px-2 pt-1 pb-2 sm:px-1.5">
          @if (options().length) {
            <p class="px-3 pt-2 pb-1 text-xs font-bold tracking-wide text-ink-muted uppercase">
              {{ t().brands.inUse }}
            </p>
            <ul role="list">
              @for (o of options(); track o.name) {
                <li>
                  <button
                    type="button"
                    class="flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-base text-ink transition-colors hover:bg-canvas aria-pressed:bg-brand-50 aria-pressed:font-semibold aria-pressed:text-brand-900 sm:min-h-10 sm:text-[0.9375rem]"
                    [attr.aria-pressed]="o.selected"
                    (click)="toggle(o.name)"
                  >
                    <span
                      class="grid size-5 shrink-0 place-items-center rounded border"
                      [class.border-brand-600]="o.selected"
                      [class.bg-brand-600]="o.selected"
                      [class.text-white]="o.selected"
                      [class.border-line-strong]="!o.selected"
                      aria-hidden="true"
                    >
                      @if (o.selected) {
                        <svg lucideCheck class="size-3.5" [strokeWidth]="3"></svg>
                      }
                    </span>
                    <span class="min-w-0 flex-1 truncate">{{ o.name }}</span>
                    <span class="shrink-0 text-sm font-normal text-ink-muted tabular-nums">{{
                      t().brands.products(o.count)
                    }}</span>
                  </button>
                </li>
              }
            </ul>
          } @else if (!canCreate()) {
            <p class="px-3 py-3 text-[0.9375rem] text-ink-muted">{{ t().brands.none }}</p>
          }
          @if (canCreate()) {
            <button
              type="button"
              class="mt-1 flex min-h-12 w-full items-center gap-2 rounded-lg border-t border-line px-3 text-left text-base font-semibold text-brand-700 transition-colors hover:bg-brand-50 sm:min-h-10 sm:text-[0.9375rem]"
              (click)="create()"
            >
              <svg lucidePlus class="size-[1.125rem] shrink-0" aria-hidden="true"></svg>
              <span class="min-w-0 truncate">{{ t().brands.create(typed()) }}</span>
            </button>
          }
        </div>
        <p class="border-t border-line px-5 py-2.5 text-sm text-ink-muted sm:px-4">
          {{ t().brands.help }}
        </p>
      }
    </dialog>
  `,
})
export class BrandPicker {
  private readonly produce = inject(ProduceService);
  protected readonly t = inject(I18nService).t;
  protected readonly maxLength = PRODUCE_MAX.brand;
  protected readonly maxBrands = PRODUCE_MAX.brands;

  /** After a brand was added or removed, with the item's brands now. */
  readonly changed = output<{ readonly id: string; readonly brands: readonly string[] }>();

  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('search');
  private readonly all = this.produce.watchAll().items;

  private readonly itemId = signal<string | null>(null);
  /** The item as it is now, so a brand saved shows as chosen at once. */
  protected readonly item = computed(() => this.all()?.find((p) => p.id === this.itemId()) ?? null);
  protected readonly query = signal('');
  protected readonly typed = computed(() => this.query().replace(/\s+/g, ' ').trim());
  protected readonly saving = signal(false);
  protected readonly failed = signal(false);
  protected readonly full = signal(false);
  protected readonly top = signal<number | null>(null);
  protected readonly left = signal<number | null>(null);
  private opener: HTMLElement | null = null;

  /** Every brand in use, the ones of this item first ticked, filtered by what is typed. */
  protected readonly options = computed(() => {
    const own = this.item()?.brands ?? [];
    const q = fold(this.typed());
    return brandsInUse(this.all() ?? [])
      .filter((b) => !q || fold(b.name).includes(q))
      .map((b) => ({ ...b, selected: own.some((x) => sameBrand(x, b.name)) }));
  });

  protected readonly canCreate = computed(() => {
    const typed = this.typed();
    return !!typed && !brandsInUse(this.all() ?? []).some((b) => sameBrand(b.name, typed));
  });

  protected label(p: Produce): string {
    return produceName(p) + (p.unit ? ' ' + p.unit : '');
  }

  /** Opens for one item, next to the button that was tapped. */
  open(item: Produce, opener: HTMLElement | null): void {
    const dialog = this.dialog()?.nativeElement;
    if (!dialog) return;
    this.itemId.set(item.id);
    this.query.set('');
    this.failed.set(false);
    this.full.set(false);
    this.opener = opener;
    this.place(opener);
    dialog.showModal();
    // On a phone the keyboard would cover the list: the search gets focus only on wide screens.
    if (this.wide()) this.searchInput()?.nativeElement.focus();
  }

  close(): void {
    this.dialog()?.nativeElement.close();
  }

  protected onClose(): void {
    this.itemId.set(null);
    this.opener?.focus();
    this.opener = null;
  }

  private wide(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(min-width: 40rem)').matches;
  }

  /** Under the button, or over it when there is no room below; inside the window. */
  private place(opener: HTMLElement | null): void {
    if (!opener || !this.wide()) {
      this.top.set(null);
      this.left.set(null);
      return;
    }
    const r = opener.getBoundingClientRect();
    const below = r.bottom + 6;
    const top = below + PANEL_H > innerHeight ? Math.max(8, r.top - PANEL_H - 6) : below;
    this.top.set(Math.round(top));
    this.left.set(Math.round(Math.min(Math.max(8, r.left), innerWidth - PANEL_W - 8)));
  }

  /** A click on the dialog itself (not its content) is a click on the backdrop. */
  protected onDialogClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.close();
  }

  protected onEnter(event: Event): void {
    event.preventDefault();
    if (this.canCreate()) {
      void this.create();
      return;
    }
    const first = this.options()[0];
    if (first && this.typed()) void this.toggle(first.name);
  }

  protected async create(): Promise<void> {
    const typed = this.typed();
    if (!typed) return;
    if (await this.toggle(typed)) this.query.set('');
  }

  /** Adds the brand to the item, or takes it off; true once saved. */
  protected async toggle(brand: string): Promise<boolean> {
    const item = this.item();
    if (!item || this.saving()) return false;
    const has = item.brands.some((b) => sameBrand(b, brand));
    if (!has && item.brands.length >= PRODUCE_MAX.brands) {
      this.full.set(true);
      return false;
    }
    this.full.set(false);
    const brands = has
      ? item.brands.filter((b) => !sameBrand(b, brand))
      : [...item.brands, brand.slice(0, PRODUCE_MAX.brand)];
    this.saving.set(true);
    this.failed.set(false);
    try {
      await this.produce.setBrands(item.id, brands);
    } catch {
      this.failed.set(true);
      return false;
    } finally {
      this.saving.set(false);
    }
    this.changed.emit({ id: item.id, brands });
    return true;
  }
}

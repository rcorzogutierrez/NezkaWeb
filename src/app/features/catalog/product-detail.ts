import {
  Component,
  type ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { NgOptimizedImage } from '@angular/common';
import { RouterLink } from '@angular/router';
import {
  LucideArrowLeft,
  LucideChevronLeft,
  LucideChevronRight,
  LucideImageOff,
  LucidePencil,
  LucideX,
  LucideZoomIn,
} from '@lucide/angular';
import { convertWeight, formatWeight } from '../../core/estimates/weight';
import { I18nService } from '../../core/i18n/i18n.service';
import { type Product, type WeightUnit, formatMoney, unitPrice } from '../../core/products/product';
import { sizeConversions } from '../../core/products/size';
import { PhotoZoom } from '../../shared/ui/photo-zoom';
import { StatusBadge } from '../../shared/ui/status-badge';

/** The other unit shown under a box weight: kilos for pounds and ounces, pounds for the rest. */
const OTHER_WEIGHT_UNIT: Record<WeightUnit, WeightUnit> = { lb: 'kg', oz: 'kg', kg: 'lb', g: 'lb' };

/** A box weight and its conversion: { main: "26.5 lb", other: "12.02 kg" }, or null. */
export function boxWeightLines(
  p: Pick<Product, 'boxWeight' | 'boxWeightUnit'>,
): { main: string; other: string } | null {
  if (!p.boxWeight) return null;
  const other = OTHER_WEIGHT_UNIT[p.boxWeightUnit];
  return {
    main: `${formatWeight(p.boxWeight)} ${p.boxWeightUnit}`,
    other: `${formatWeight(convertWeight(p.boxWeight, p.boxWeightUnit)[other])} ${other}`,
  };
}

/** The size in its first other unit ("907.18 g" for 32 oz), or '' for text sizes. */
export function sizeOtherUnit(p: Pick<Product, 'sizeValue' | 'sizeUnit'>): string {
  if (!p.sizeValue || !p.sizeUnit || p.sizeUnit === 'text') return '';
  return sizeConversions(p.sizeValue, p.sizeUnit).split(' · ')[0] ?? '';
}

/**
 * One product of the catalog in a dialog: its photo large (it opens on the whole screen to zoom)
 * and a summary of its data. On phones it takes the whole screen. Previous / next (buttons or
 * the ← → keys) walk the catalog list in its current order and search.
 */
@Component({
  selector: 'app-catalog-product-detail',
  imports: [
    NgOptimizedImage,
    RouterLink,
    LucideArrowLeft,
    LucideChevronLeft,
    LucideChevronRight,
    LucideImageOff,
    LucidePencil,
    LucideX,
    LucideZoomIn,
    PhotoZoom,
    StatusBadge,
  ],
  templateUrl: './product-detail.html',
})
export class CatalogProductDetail {
  protected readonly t = inject(I18nService).t;

  readonly product = input.required<Product>();
  /** 1-based place of the product in the list, and the list's length. */
  readonly position = input.required<number>();
  readonly total = input.required<number>();
  readonly included = input.required<boolean>();
  /** "price, photo" when the product is left out of the PDF for missing data, else ''. */
  readonly gap = input('');

  readonly move = output<-1 | 1>();
  readonly toggled = output<boolean>();
  readonly closed = output<void>();

  protected readonly money = formatMoney;
  protected readonly unit = computed(() => unitPrice(this.product()));
  protected readonly weight = computed(() => boxWeightLines(this.product()));
  protected readonly sizeOther = computed(() => sizeOtherUnit(this.product()));
  protected readonly hasPrevious = computed(() => this.position() > 1);
  protected readonly hasNext = computed(() => this.position() < this.total());

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly zoom = viewChild<PhotoZoom>(PhotoZoom);

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  close(): void {
    this.dialog().nativeElement.close();
  }

  protected step(direction: -1 | 1): void {
    if (direction === -1 ? this.hasPrevious() : this.hasNext()) this.move.emit(direction);
  }

  protected onKey(event: KeyboardEvent): void {
    if (event.target instanceof HTMLInputElement && event.target.type !== 'checkbox') return;
    if (event.key === 'ArrowLeft') this.step(-1);
    else if (event.key === 'ArrowRight') this.step(1);
    else return;
    event.preventDefault();
  }

  protected openZoom(): void {
    this.zoom()?.open();
  }

  /** A click on the dialog itself (not its content) is a click on the backdrop. */
  protected onDialogClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.close();
  }
}

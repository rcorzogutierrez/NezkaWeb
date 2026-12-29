import {
  Component,
  type ElementRef,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { LucideMinus, LucidePlus, LucideX } from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 5;
/** Zoom a double tap (or double click) jumps to from the whole photo. */
export const DOUBLE_TAP_ZOOM = 2.5;
const STEP = 1.5;
const DOUBLE_TAP_MS = 300;
const TAP_SLOP = 10;

export function clampZoom(scale: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
}

/** How far the photo may move at a zoom: no further than its own edges. */
export function clampPan(offset: number, scale: number, size: number): number {
  const limit = ((scale - 1) * size) / 2;
  return Math.min(limit, Math.max(-limit, offset));
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * A product photo on the whole screen. Pinch, double tap, the mouse wheel, the + and − buttons
 * or the + − 0 keys zoom it; dragging moves it once it is zoomed. Esc or the X closes it.
 */
@Component({
  selector: 'app-photo-zoom',
  imports: [LucideMinus, LucidePlus, LucideX],
  template: `
    <!-- Keys + − 0 zoom while the dialog has focus; its buttons do the same. -->
    <!-- eslint-disable-next-line @angular-eslint/template/interactive-supports-focus -->
    <dialog
      #dialog
      [attr.aria-label]="alt()"
      class="m-0 h-dvh max-h-none w-dvw max-w-none overflow-hidden bg-white p-0 backdrop:bg-white"
      (close)="reset()"
      (keydown)="onKey($event)"
    >
      <div
        #stage
        class="relative size-full touch-none overflow-hidden select-none"
        [class.cursor-zoom-in]="scale() === 1"
        [class.cursor-grab]="scale() > 1"
        (pointerdown)="onPointerDown($event)"
        (pointermove)="onPointerMove($event)"
        (pointerup)="onPointerUp($event)"
        (pointercancel)="onPointerUp($event)"
        (wheel)="onWheel($event)"
      >
        <!-- eslint-disable @angular-eslint/template/prefer-ngsrc -->
        <img
          [src]="src()"
          [alt]="alt()"
          draggable="false"
          class="absolute inset-0 size-full object-contain will-change-transform"
          [style.transform]="transform()"
        />
        <!-- eslint-enable @angular-eslint/template/prefer-ngsrc -->
      </div>
      <button
        type="button"
        class="absolute top-3 right-3 grid size-11 place-items-center rounded-full border border-line bg-white text-ink shadow-panel hover:text-brand-700"
        [attr.aria-label]="t().catalog.zoom.close"
        (click)="close()"
        autofocus
      >
        <svg lucideX class="size-5" aria-hidden="true"></svg>
      </button>
      <div
        class="absolute bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-line bg-white p-1.5 shadow-panel"
        role="group"
        [attr.aria-label]="t().catalog.zoom.controls"
      >
        <button
          type="button"
          class="grid size-11 place-items-center rounded-full text-ink hover:bg-canvas disabled:text-ink-subtle disabled:hover:bg-transparent"
          [attr.aria-label]="t().catalog.zoom.zoomOut"
          [disabled]="scale() <= 1"
          (click)="zoomBy(1 / step)"
        >
          <svg lucideMinus class="size-5" aria-hidden="true"></svg>
        </button>
        <output class="w-14 text-center font-semibold text-ink tabular-nums" aria-live="polite">
          {{ percent() }}%
        </output>
        <button
          type="button"
          class="grid size-11 place-items-center rounded-full text-ink hover:bg-canvas disabled:text-ink-subtle disabled:hover:bg-transparent"
          [attr.aria-label]="t().catalog.zoom.zoomIn"
          [disabled]="scale() >= max"
          (click)="zoomBy(step)"
        >
          <svg lucidePlus class="size-5" aria-hidden="true"></svg>
        </button>
      </div>
    </dialog>
  `,
})
export class PhotoZoom {
  protected readonly t = inject(I18nService).t;
  readonly src = input.required<string>();
  readonly alt = input.required<string>();

  protected readonly step = STEP;
  protected readonly max = MAX_ZOOM;
  protected readonly scale = signal(1);
  protected readonly x = signal(0);
  protected readonly y = signal(0);
  protected readonly percent = computed(() => Math.round(this.scale() * 100));
  protected readonly transform = computed(
    () => `translate(${this.x()}px, ${this.y()}px) scale(${this.scale()})`,
  );

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');

  private readonly pointers = new Map<number, Point>();
  private pinch: { distance: number; scale: number } | null = null;
  private tap: { at: number; point: Point } | null = null;
  private downAt: Point | null = null;

  open(): void {
    this.reset();
    this.dialog().nativeElement.showModal();
  }

  close(): void {
    this.dialog().nativeElement.close();
  }

  protected reset(): void {
    this.scale.set(1);
    this.x.set(0);
    this.y.set(0);
    this.pointers.clear();
    this.pinch = null;
    this.tap = null;
  }

  protected zoomBy(factor: number): void {
    this.setScale(this.scale() * factor);
  }

  private setScale(scale: number): void {
    const next = clampZoom(scale);
    this.scale.set(next);
    this.pan(this.x(), this.y());
  }

  private pan(x: number, y: number): void {
    const stage = this.stage().nativeElement;
    this.x.set(clampPan(x, this.scale(), stage.clientWidth));
    this.y.set(clampPan(y, this.scale(), stage.clientHeight));
  }

  protected onKey(event: KeyboardEvent): void {
    if (event.key === '+' || event.key === '=') this.zoomBy(STEP);
    else if (event.key === '-' || event.key === '_') this.zoomBy(1 / STEP);
    else if (event.key === '0') this.setScale(1);
    else return;
    event.preventDefault();
  }

  protected onWheel(event: WheelEvent): void {
    event.preventDefault();
    this.zoomBy(Math.exp(-event.deltaY * 0.002));
  }

  protected onPointerDown(event: PointerEvent): void {
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (this.pointers.size === 1) this.downAt = { x: event.clientX, y: event.clientY };
    if (this.pointers.size === 2) {
      this.pinch = { distance: this.spread(), scale: this.scale() };
      this.tap = null;
    }
  }

  protected onPointerMove(event: PointerEvent): void {
    const before = this.pointers.get(event.pointerId);
    if (!before) return;
    const now = { x: event.clientX, y: event.clientY };
    this.pointers.set(event.pointerId, now);
    if (this.pinch && this.pointers.size === 2) {
      const distance = this.spread();
      if (this.pinch.distance > 0)
        this.setScale((this.pinch.scale * distance) / this.pinch.distance);
    } else if (this.pointers.size === 1 && this.scale() > 1) {
      this.pan(this.x() + now.x - before.x, this.y() + now.y - before.y);
    }
  }

  protected onPointerUp(event: PointerEvent): void {
    if (!this.pointers.delete(event.pointerId)) return;
    if (this.pointers.size < 2) this.pinch = null;
    if (this.pointers.size > 0 || event.type === 'pointercancel') return;
    const point = { x: event.clientX, y: event.clientY };
    const start = this.downAt;
    this.downAt = null;
    if (!start || far(start, point)) {
      this.tap = null;
      return;
    }
    const last = this.tap;
    if (last && event.timeStamp - last.at < DOUBLE_TAP_MS && !far(last.point, point)) {
      this.tap = null;
      this.setScale(this.scale() > 1 ? 1 : DOUBLE_TAP_ZOOM);
    } else {
      this.tap = { at: event.timeStamp, point };
    }
  }

  private spread(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }
}

function far(a: Point, b: Point): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) > TAP_SLOP;
}

import { Component, computed, inject, input, signal } from '@angular/core';
import { LucideCamera, LucideLoaderCircle, LucidePlus, LucideX } from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';
import { type Produce } from '../../core/produce/produce';
import { PRODUCE_PHOTOS_MAX } from '../../core/produce/produce-photos';
import { ProducePhotos } from '../../core/produce/produce-photos.service';
import { ProduceService } from '../../core/produce/produce.service';
import { FormAlert } from '../../shared/ui/form-alert';

/**
 * The photos of a produce item, in its form: added and removed at once (not with Save), kept
 * for every user. The same picture is never kept twice.
 */
@Component({
  selector: 'app-produce-photos-field',
  host: { class: 'block' },
  imports: [LucideCamera, LucideLoaderCircle, LucidePlus, LucideX, FormAlert],
  template: `
    <section class="form-block" aria-labelledby="sec-photos">
      <h2 id="sec-photos" class="form-heading">
        <svg lucideCamera class="size-4" aria-hidden="true"></svg>
        {{ t().produce.photos.title }}
      </h2>
      @if (item(); as p) {
        <p class="-mt-1 mb-3 text-sm text-ink-muted">{{ t().produce.photos.help(max) }}</p>
        <ul class="flex flex-wrap gap-3">
          @for (photo of photos(); track photo.id; let i = $index) {
            <li class="relative">
              <!-- Thumbnails are data URLs kept in the item, which NgOptimizedImage does not take. -->
              <!-- eslint-disable @angular-eslint/template/prefer-ngsrc -->
              <img
                [src]="photo.thumb"
                [alt]="t().produce.photos.photoOf(p.name, i + 1)"
                width="96"
                height="96"
                class="size-24 rounded-lg border border-line object-cover"
              />
              <!-- eslint-enable @angular-eslint/template/prefer-ngsrc -->
              <button
                type="button"
                class="absolute -top-2 -right-2 grid size-8 place-items-center rounded-full border border-line-strong bg-white text-ink shadow-sm hover:bg-canvas disabled:opacity-60 pointer-coarse:-top-3 pointer-coarse:-right-3 pointer-coarse:size-11"
                [attr.aria-label]="t().produce.photos.remove(i + 1)"
                [disabled]="busy()"
                (click)="remove(photo.id)"
              >
                <svg lucideX class="size-4" aria-hidden="true"></svg>
              </button>
            </li>
          }
          @if (photos().length < max) {
            <li>
              <label
                class="grid size-24 cursor-pointer place-items-center rounded-lg border-2 border-dashed border-line-strong px-1 text-center text-sm font-semibold text-brand-600 transition-colors hover:bg-brand-50 has-focus-visible:ring-2 has-focus-visible:ring-brand-600 has-disabled:cursor-progress"
              >
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  class="sr-only"
                  [attr.aria-label]="t().produce.photos.addOf(p.name)"
                  [disabled]="busy()"
                  (change)="add(p, $event)"
                />
                @if (busy()) {
                  <span class="grid justify-items-center gap-1 text-ink-muted">
                    <svg lucideLoaderCircle class="size-5 animate-spin" aria-hidden="true"></svg>
                    {{ t().produce.photos.adding }}
                  </span>
                } @else {
                  <span class="grid justify-items-center gap-1">
                    <svg lucidePlus class="size-5" aria-hidden="true"></svg>
                    {{ t().produce.photos.add }}
                  </span>
                }
              </label>
            </li>
          }
        </ul>
        <div aria-live="polite" class="empty:hidden">
          @switch (notice()) {
            @case ('duplicate') {
              <app-form-alert class="mt-3 block" tone="info">{{
                t().produce.photos.duplicate
              }}</app-form-alert>
            }
            @case ('full') {
              <app-form-alert class="mt-3 block" tone="info">{{
                t().produce.photos.full(max)
              }}</app-form-alert>
            }
            @case ('failed') {
              <app-form-alert class="mt-3 block">{{ t().produce.photos.failed }}</app-form-alert>
            }
            @case ('removeFailed') {
              <app-form-alert class="mt-3 block">{{
                t().produce.photos.removeFailed
              }}</app-form-alert>
            }
          }
        </div>
      } @else {
        <p class="-mt-1 text-sm text-ink-muted">{{ t().produce.photos.saveFirst }}</p>
      }
    </section>
  `,
})
export class ProducePhotosField {
  private readonly produce = inject(ProduceService);
  private readonly adder = inject(ProducePhotos);
  protected readonly t = inject(I18nService).t;
  protected readonly max = PRODUCE_PHOTOS_MAX;

  /** The item being edited; absent while it is new. */
  readonly item = input<Produce | null>();
  protected readonly photos = computed(() => this.item()?.photos ?? []);
  protected readonly busy = signal(false);
  protected readonly notice = signal<'duplicate' | 'full' | 'failed' | 'removeFailed' | null>(null);

  protected async add(item: Produce, event: Event): Promise<void> {
    const field = event.target as HTMLInputElement;
    const files = [...(field.files ?? [])];
    field.value = '';
    if (!files.length) return;
    this.notice.set(null);
    this.busy.set(true);
    try {
      const result = await this.adder.add(item.id, files);
      if (result.failed) this.notice.set('failed');
      else if (result.full) this.notice.set('full');
      else if (result.duplicates) this.notice.set('duplicate');
    } finally {
      this.busy.set(false);
    }
  }

  protected async remove(photoId: string): Promise<void> {
    const item = this.item();
    if (!item) return;
    this.notice.set(null);
    this.busy.set(true);
    try {
      await this.produce.removePhoto(item.id, photoId);
    } catch {
      this.notice.set('removeFailed');
    } finally {
      this.busy.set(false);
    }
  }
}

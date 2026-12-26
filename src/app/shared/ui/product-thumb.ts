import { NgOptimizedImage } from '@angular/common';
import { Component, input } from '@angular/core';

/**
 * A product photo in a small box of a list (Productos, Catálogo, the invoice picker and lines).
 * It shows the 128 px thumbnail that already comes inside the product document, so a page of
 * the list downloads no photos at all; only a product saved before thumbnails existed falls
 * back to the full 600 px photo from Storage. The parent gives the box its size (`relative`).
 */
@Component({
  selector: 'app-product-thumb',
  imports: [NgOptimizedImage],
  host: { class: 'relative block' },
  template: `
    @if (thumb()) {
      <!-- NgOptimizedImage does not take data URLs. -->
      <!-- eslint-disable @angular-eslint/template/prefer-ngsrc -->
      <img
        [src]="thumb()"
        [alt]="alt()"
        width="128"
        height="128"
        loading="lazy"
        decoding="async"
        class="absolute inset-0 size-full object-contain"
      />
      <!-- eslint-enable @angular-eslint/template/prefer-ngsrc -->
    } @else if (url()) {
      <img [ngSrc]="url()" [alt]="alt()" fill class="object-contain" />
    }
  `,
})
export class ProductThumb {
  /** The data URL kept in the product (`photoThumb`). */
  readonly thumb = input('');
  /** The full photo in Storage (`photoUrl`), used only when there is no thumbnail. */
  readonly url = input('');
  readonly alt = input('');
}

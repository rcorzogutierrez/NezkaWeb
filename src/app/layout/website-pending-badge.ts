import { Component, computed, inject } from '@angular/core';
import { I18nService } from '../core/i18n/i18n.service';
import { ProductsService } from '../core/products/products.service';
import { pendingChanges } from '../core/website/pending-changes';
import { ShowcaseService } from '../core/website/showcase.service';

/**
 * Number of product changes not yet on the public website, next to "Website" in the sidebar.
 * Administrators only. It reuses the shared product listener (which then stays open for the
 * session, so moving between pages costs no new reads) plus one small document.
 */
@Component({
  selector: 'app-website-pending-badge',
  template: `
    @if (count(); as n) {
      <span
        class="grid h-5 min-w-5 place-items-center rounded-full bg-amber-400 px-1.5 text-xs font-bold text-ink tabular-nums"
        aria-hidden="true"
        >{{ n }}</span
      >
      <span class="sr-only">{{ ' ' + t().website.pending.nav(n) }}</span>
    }
  `,
  host: { class: 'ml-auto flex' },
})
export class WebsitePendingBadge {
  protected readonly t = inject(I18nService).t;
  private readonly products = inject(ProductsService).watchAll().products;
  private readonly published = inject(ShowcaseService).watch().showcase;

  protected readonly count = computed(() => {
    const published = this.published();
    const products = this.products();
    if (!published || !products) return 0;
    return pendingChanges(published, products, published.showPrices).changes.length;
  });
}

import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  LucideArrowRight,
  LucideCircleCheck,
  LucideExternalLink,
  LucideGlobe,
  LucideLoaderCircle,
  LucideTriangleAlert,
} from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';
import { formatMoney } from '../../core/products/product';
import { ProductsService } from '../../core/products/products.service';
import { type FieldChange, pendingChanges } from '../../core/website/pending-changes';
import { type ShowcaseSkip, planShowcase } from '../../core/website/showcase';
import { ShowcaseService } from '../../core/website/showcase.service';
import { FormAlert } from '../../shared/ui/form-alert';
import { DEFAULT_PAGE_SIZE, Paginator, pageSlice } from '../../shared/ui/paginator';

/** The Nezka page of the public website. Update it when the address changes. */
export const WEBSITE_NEZKA_URL = 'https://elpidiojrproduce.us/nezka';

const SKIP_ORDER: readonly ShowcaseSkip[] = ['inactive', 'noRef', 'duplicateRef'];

/**
 * Publishes the active Nezka products (and, if chosen, their price per box) to the public
 * website. Administrators only.
 */
@Component({
  selector: 'app-website-page',
  imports: [
    RouterLink,
    LucideArrowRight,
    LucideCircleCheck,
    LucideExternalLink,
    LucideGlobe,
    LucideLoaderCircle,
    LucideTriangleAlert,
    FormAlert,
    Paginator,
  ],
  templateUrl: './website-page.html',
})
export class WebsitePage {
  private readonly showcase = inject(ShowcaseService);
  private readonly i18n = inject(I18nService);
  protected readonly t = this.i18n.t;
  protected readonly websiteUrl = WEBSITE_NEZKA_URL;

  private readonly live = inject(ProductsService).watchAll();
  protected readonly products = this.live.products;
  protected readonly loadFailed = this.live.error;

  /** What the website shows now, live: it updates by itself after publishing. */
  private readonly now = this.showcase.watch();
  protected readonly published = this.now.showcase;
  protected readonly publishedFailed = this.now.error;

  /** Starts as published last time; prices are shown when nothing was ever published. */
  protected readonly showPrices = linkedSignal(() => this.published()?.showPrices ?? true);

  /** What pressing Publish would change on the website, against the last publication. */
  protected readonly pending = computed(() => {
    const published = this.published();
    const products = this.products();
    return published && products ? pendingChanges(published, products, this.showPrices()) : null;
  });
  /** The pending changes are a list like any other: one page at a time. */
  protected readonly page = signal(1);
  protected readonly pageSize = signal<number>(DEFAULT_PAGE_SIZE);
  protected readonly pageChanges = computed(() =>
    pageSlice(this.pending()?.changes ?? [], this.page(), this.pageSize()),
  );
  protected readonly pendingCount = computed(() => {
    const p = this.pending();
    return p ? p.changes.length + (p.prices ? 1 : 0) : 0;
  });

  protected readonly plan = computed(() => planShowcase(this.products() ?? [], this.showPrices()));
  protected readonly skips = computed(() =>
    SKIP_ORDER.flatMap((why) => {
      const n = this.plan().skipped.get(why) ?? 0;
      return n ? [this.t().website.skip[why](n)] : [];
    }),
  );

  protected readonly publishedOn = computed(() => {
    const at = this.published()?.publishedAt;
    if (!at) return '';
    return new Intl.DateTimeFormat(this.i18n.language() === 'es' ? 'es-US' : 'en-US', {
      dateStyle: 'long',
      timeStyle: 'short',
    }).format(at.toDate());
  });

  /** One side of a field change, as text. */
  protected fieldText(change: FieldChange, side: 'before' | 'after'): string {
    const pending = this.t().website.pending;
    switch (change.field) {
      case 'price': {
        const value = change[side];
        return value === null ? pending.noPrice : formatMoney(value);
      }
      case 'photo':
      case 'page':
        return '';
      default:
        return change[side] || pending.empty;
    }
  }

  protected photoText(change: FieldChange): string {
    const photo = this.t().website.pending.photo;
    if (change.field !== 'photo') return '';
    if (!change.before) return photo.added;
    return change.after ? photo.replaced : photo.removed;
  }

  protected readonly busy = signal(false);
  protected readonly result = signal<'done' | 'failed' | null>(null);

  protected async publish(): Promise<void> {
    const plan = this.plan();
    if (this.busy() || !this.products() || !plan.items.length) return;
    this.busy.set(true);
    this.result.set(null);
    try {
      await this.showcase.publish(plan.items, this.showPrices());
      this.result.set('done');
    } catch {
      this.result.set('failed');
    } finally {
      this.busy.set(false);
    }
  }
}

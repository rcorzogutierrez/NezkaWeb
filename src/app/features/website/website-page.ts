import { Component, computed, inject, linkedSignal, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LucideExternalLink, LucideGlobe, LucideLoaderCircle } from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';
import { ProductsService } from '../../core/products/products.service';
import { type ShowcaseSkip, planShowcase } from '../../core/website/showcase';
import { ShowcaseService } from '../../core/website/showcase.service';
import { FormAlert } from '../../shared/ui/form-alert';

/** The Nezka page of the public website. Update it when the address changes. */
export const WEBSITE_NEZKA_URL = 'https://web-elpidiojrproduce.web.app/nezka';

const SKIP_ORDER: readonly ShowcaseSkip[] = ['inactive', 'noRef', 'duplicateRef'];

/**
 * Publishes the active Nezka products (and, if chosen, their price per box) to the public
 * website. Administrators only.
 */
@Component({
  selector: 'app-website-page',
  imports: [RouterLink, LucideExternalLink, LucideGlobe, LucideLoaderCircle, FormAlert],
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

  /** What the website shows now. */
  protected readonly current = resource({ loader: () => this.showcase.get() });

  /** Starts as published last time; prices are shown when nothing was ever published. */
  protected readonly showPrices = linkedSignal(() => this.current.value()?.showPrices ?? true);

  protected readonly plan = computed(() => planShowcase(this.products() ?? [], this.showPrices()));
  protected readonly skips = computed(() =>
    SKIP_ORDER.flatMap((why) => {
      const n = this.plan().skipped.get(why) ?? 0;
      return n ? [this.t().website.skip[why](n)] : [];
    }),
  );

  protected readonly publishedOn = computed(() => {
    const at = this.current.value()?.publishedAt;
    if (!at) return '';
    return new Intl.DateTimeFormat(this.i18n.language() === 'es' ? 'es-US' : 'en-US', {
      dateStyle: 'long',
      timeStyle: 'short',
    }).format(at.toDate());
  });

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
      this.current.reload();
    } catch {
      this.result.set('failed');
    } finally {
      this.busy.set(false);
    }
  }
}

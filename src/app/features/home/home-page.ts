import { NgOptimizedImage } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  LucideArrowRight,
  LucideChevronRight,
  LucideCircleAlert,
  LucideCircleCheck,
  LucideFilePlus,
  LucideGlobe,
  LucideImageOff,
  LucidePackagePlus,
  LucideReceiptText,
  LucideTriangleAlert,
  LucideUserPlus,
} from '@lucide/angular';
import { AuthService } from '../../core/auth/auth.service';
import { dayPart, firstName, summarize } from '../../core/dashboard/summary';
import { displayDate, todayIso } from '../../core/estimates/estimate';
import { I18nService } from '../../core/i18n/i18n.service';
import { InvoicesService } from '../../core/invoices/invoices.service';
import { formatMoney } from '../../core/products/product';
import { ProductsService } from '../../core/products/products.service';
import { pendingChanges } from '../../core/website/pending-changes';
import { ShowcaseService } from '../../core/website/showcase.service';
import { FormAlert } from '../../shared/ui/form-alert';
import { InventoryCard } from './inventory-card';

/** A figure in the top band. Only figures above zero are shown. */
interface Figure {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly detail: string;
  readonly link: string | readonly string[];
  readonly tone: 'plain' | 'danger' | 'brand';
}

/** Tailwind needs the literal class names. */
const COLUMNS = ['', 'lg:grid-cols-1', 'lg:grid-cols-2', 'lg:grid-cols-3', 'lg:grid-cols-4'];

/**
 * The page after signing in: greeting, quick actions, the money that matters (only figures
 * above zero), what needs attention (only what exists), recent invoices and the inventory.
 */
@Component({
  selector: 'app-home-page',
  imports: [
    NgOptimizedImage,
    RouterLink,
    LucideArrowRight,
    LucideChevronRight,
    LucideCircleAlert,
    LucideCircleCheck,
    LucideFilePlus,
    LucideGlobe,
    LucideImageOff,
    LucidePackagePlus,
    LucideReceiptText,
    LucideTriangleAlert,
    LucideUserPlus,
    FormAlert,
    InventoryCard,
  ],
  templateUrl: './home-page.html',
})
export class HomePage {
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(I18nService);
  protected readonly t = this.i18n.t;

  private readonly now = new Date();
  protected readonly year = this.now.getFullYear();
  private readonly today = todayIso(this.now);

  private readonly products = inject(ProductsService).watchAll();
  private readonly invoices = inject(InvoicesService).watchAll();
  /** Changes not yet on the website: administrators publish it, so only they see them. */
  private readonly showcase = this.auth.isAdmin() ? inject(ShowcaseService).watch() : null;

  protected readonly loadFailed = computed(() => this.products.error() || this.invoices.error());

  protected readonly summary = computed(() => {
    const products = this.products.products();
    const invoices = this.invoices.invoices();
    if (!products || !invoices) return null;
    return summarize(products, invoices, this.today, this.now.getTime());
  });

  protected readonly websiteChanges = computed(() => {
    const published = this.showcase?.showcase();
    const products = this.products.products();
    if (!published || !products) return 0;
    return pendingChanges(published, products, published.showPrices).changes.length;
  });

  private readonly monthName = computed(() =>
    new Intl.DateTimeFormat(this.locale(), { month: 'long' }).format(this.now),
  );

  /** Figures above zero, in this order: to collect, overdue, this month, this year. */
  protected readonly figures = computed<readonly Figure[]>(() => {
    const s = this.summary();
    if (!s) return [];
    const h = this.t().home;
    const oldest = s.overdue.oldest?.invoice;
    const all: (Figure | null)[] = [
      s.receivable.total > 0
        ? {
            key: 'receivable',
            label: h.receivable,
            value: formatMoney(s.receivable.total),
            detail: h.receivableDetail(s.receivable.count),
            link: '/invoices',
            tone: 'plain',
          }
        : null,
      s.overdue.total > 0 && oldest
        ? {
            key: 'overdue',
            label: h.overdue,
            value: formatMoney(s.overdue.total),
            detail: h.overdueDetail(s.overdue.count, oldest.clientName),
            link: s.overdue.count === 1 ? ['/invoices', oldest.id] : '/invoices',
            tone: 'danger',
          }
        : null,
      s.month.total > 0
        ? {
            key: 'month',
            label: h.invoicedIn(this.monthName()),
            value: formatMoney(s.month.total),
            detail: h.invoices(s.month.count),
            link: '/invoices',
            tone: 'plain',
          }
        : null,
      s.year.total > 0
        ? {
            key: 'year',
            label: h.invoicedIn(String(this.year)),
            value: formatMoney(s.year.total),
            detail: h.invoices(s.year.count),
            link: '/invoices',
            tone: 'brand',
          }
        : null,
    ];
    return all.filter((f): f is Figure => f !== null);
  });

  protected readonly columns = computed(() => COLUMNS[this.figures().length] ?? '');

  /** Something on the "needs attention" list. */
  protected readonly hasAttention = computed(() => {
    const s = this.summary();
    return !!s && (s.overdue.count > 0 || s.missingData > 0 || this.websiteChanges() > 0);
  });

  protected readonly greeting = computed(() => {
    const u = this.auth.user();
    const name = u ? firstName(u.name, u.email) : '';
    return this.t().home.greeting[dayPart(this.now.getHours())](name);
  });

  protected readonly todayText = computed(() =>
    new Intl.DateTimeFormat(this.locale(), {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(this.now),
  );

  protected readonly money = formatMoney;
  protected readonly skeleton = [0, 1, 2, 3];

  private locale(): string {
    return this.i18n.language() === 'es' ? 'es-US' : 'en-US';
  }

  protected date(iso: string): string {
    return displayDate(iso, this.i18n.language());
  }
}

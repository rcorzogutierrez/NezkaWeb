import {
  Component,
  DOCUMENT,
  type ElementRef,
  afterNextRender,
  computed,
  inject,
  Injector,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { ProductThumb } from '../../shared/ui/product-thumb';
import { RouterLink } from '@angular/router';
import {
  LucideChevronRight,
  LucideExternalLink,
  LucideFileDown,
  LucideImageOff,
  LucideLoaderCircle,
  LucideMail,
  LucideMessageCircle,
  LucidePackage,
  LucidePlus,
  LucideSearch,
  LucideShare2,
  LucideX,
} from '@lucide/angular';
import { todayIso } from '../../core/estimates/estimate';
import { I18nService } from '../../core/i18n/i18n.service';
import { catalogFileName } from '../../core/pdf/catalog';
import { PdfService } from '../../core/pdf/pdf.service';
import { emailLink, shareFile, whatsappLink } from '../../core/pdf/share';
import {
  type MissingInfo,
  type Product,
  formatMoney,
  matchesProductSearch,
  missingInfo,
  unitPrice,
} from '../../core/products/product';
import { ProductsService } from '../../core/products/products.service';
import {
  NO_CATEGORY,
  categoryCounts,
  categoryNames,
  matchesCategory,
} from '../../core/products/category';
import { fold } from '../../core/clients/client';
import { FormAlert } from '../../shared/ui/form-alert';
import { CatalogProductDetail } from './product-detail';
import { DEFAULT_PAGE_SIZE, Paginator, pageSlice } from '../../shared/ui/paginator';
import { EmptyState } from '../../shared/ui/empty-state';
import { ListSkeleton } from '../../shared/ui/list-skeleton';

/** Pick the products and download or share the catalog PDF, with or without prices. */
@Component({
  selector: 'app-catalog-page',
  imports: [
    LucideX,
    LucidePlus,
    LucidePackage,
    ListSkeleton,
    EmptyState,
    ProductThumb,
    RouterLink,
    LucideChevronRight,
    LucideExternalLink,
    LucideFileDown,
    LucideImageOff,
    LucideLoaderCircle,
    LucideMail,
    LucideMessageCircle,
    LucideSearch,
    LucideShare2,
    CatalogProductDetail,
    FormAlert,
    Paginator,
  ],
  templateUrl: './catalog-page.html',
})
export class CatalogPage {
  private readonly pdf = inject(PdfService);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  protected readonly t = inject(I18nService).t;

  private readonly live = inject(ProductsService).watchAll();
  protected readonly products = this.live.products;
  protected readonly loadFailed = this.live.error;

  protected readonly showPrices = signal(true);
  protected readonly includeInactive = signal(false);
  /** Prices are required by default so a catalog never goes out with blank prices; other gaps are optional. */
  protected readonly skipNoPrice = signal(true);
  protected readonly skipIncomplete = signal(false);
  protected readonly search = signal('');
  /** '' is every category, `none` the products without one. The PDF takes only this one. */
  protected readonly category = signal('');
  protected readonly noCategory = NO_CATEGORY;
  protected readonly groupByCategory = signal(false);
  /** Products unchecked by the person; everything else goes in, so new products do too. */
  private readonly excluded = signal<ReadonlySet<string>>(new Set());

  /** Products that can go in the catalog, in reference order. */
  private readonly candidates = computed(() =>
    (this.products() ?? []).filter(
      (p) => (p.active || this.includeInactive()) && matchesCategory(p, this.category()),
    ),
  );

  /** Categories with how many products could go in the catalog (active, or all). */
  protected readonly categories = computed(() => {
    const list = (this.products() ?? []).filter((p) => p.active || this.includeInactive());
    const counts = categoryCounts(list);
    return {
      none: counts.get(NO_CATEGORY) ?? 0,
      names: categoryNames(this.products() ?? []).map((name) => ({
        name,
        count: counts.get(fold(name)) ?? 0,
      })),
    };
  });
  protected readonly shown = computed(() =>
    this.candidates().filter((p) => matchesProductSearch(p, this.search())),
  );
  /** Missing data that keeps each product out of the catalog with the current options. */
  private readonly gaps = computed(() => {
    const price = this.showPrices() && this.skipNoPrice();
    const other = this.skipIncomplete();
    const gaps = new Map<string, MissingInfo[]>();
    for (const p of this.candidates()) {
      const lacks = missingInfo(p).filter((m) =>
        m === 'price' ? price : m !== 'boxWeight' && other,
      );
      if (lacks.length) gaps.set(p.id, lacks);
    }
    return gaps;
  });
  protected readonly chosen = computed(() =>
    this.candidates().filter((p) => !this.excluded().has(p.id) && !this.gaps().has(p.id)),
  );
  /** Checked products left out because they lack data. */
  protected readonly skipped = computed(
    () =>
      this.candidates().filter((p) => !this.excluded().has(p.id) && this.gaps().has(p.id)).length,
  );

  protected readonly money = formatMoney;
  protected readonly unitPrice = unitPrice;

  protected isIncluded(p: Product): boolean {
    return !this.excluded().has(p.id) && !this.gaps().has(p.id);
  }

  /** "falta precio, foto" when the product is left out for missing data, else ''. */
  protected gapText(p: Product): string {
    const lacks = this.gaps().get(p.id);
    if (!lacks) return '';
    const short = this.t().products.missingShort;
    return lacks.map((m) => short[m]).join(', ');
  }

  protected toggle(p: Product, included: boolean): void {
    this.excluded.update((set) => {
      const next = new Set(set);
      if (included) next.delete(p.id);
      else next.add(p.id);
      return next;
    });
  }

  /** Clears the search and the category, so every product shows again. */
  protected clearFilters(): void {
    this.search.set('');
    this.category.set('');
  }

  /** Checks or unchecks the products shown by the current search. */
  protected markShown(included: boolean): void {
    const ids = this.shown().map((p) => p.id);
    this.excluded.update((set) => {
      const next = new Set(set);
      for (const id of ids) {
        if (included) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }

  /** Back to the first page whenever the list changes shape (search or inactive products). */
  protected readonly page = linkedSignal({
    source: () => [this.search(), this.includeInactive(), this.category()],
    computation: () => 1,
  });
  protected readonly pageSize = signal<number>(DEFAULT_PAGE_SIZE);
  /** Only the rows of the current page are drawn; the PDF always takes every chosen product. */
  protected readonly pageRows = computed(() =>
    pageSlice(this.shown(), this.page(), this.pageSize()),
  );

  // The product shown in the detail dialog, if any. It walks `shown()`, the list on screen.
  private readonly detailId = signal<string | null>(null);
  protected readonly detailIndex = computed(() => {
    const id = this.detailId();
    return id ? this.shown().findIndex((p) => p.id === id) : -1;
  });
  protected readonly detail = computed(() => this.shown()[this.detailIndex()] ?? null);

  protected openDetail(p: Product): void {
    this.detailId.set(p.id);
  }

  /** A click anywhere on a row opens its detail, except on the checkbox. */
  protected onRowClick(event: MouseEvent, p: Product): void {
    if ((event.target as Element | null)?.closest('label, input, button, a')) return;
    this.openDetail(p);
  }

  protected moveDetail(direction: -1 | 1): void {
    const next = this.shown()[this.detailIndex() + direction];
    if (next) this.detailId.set(next.id);
  }

  /** Back on the list, on the page of the last product seen, with focus on its row. */
  protected closeDetail(): void {
    const index = this.detailIndex();
    const id = this.detailId();
    this.detailId.set(null);
    if (index < 0 || !id) return;
    this.page.set(Math.floor(index / this.pageSize()) + 1);
    afterNextRender(() => this.document.getElementById(`detail-${id}`)?.focus(), {
      injector: this.injector,
    });
  }

  protected readonly busy = signal(false);
  protected readonly failed = signal(false);

  /**
   * Where sharing stands: 'ready' when the PDF is made but the phone wants another tap to open
   * its share menu, 'links' on computers that can't share files (the PDF was downloaded).
   * Any change to the products or options goes back to 'idle', so an old PDF is never sent.
   */
  protected readonly shareState = linkedSignal<unknown[], 'idle' | 'ready' | 'links'>({
    source: () => [this.chosen(), this.showPrices(), this.groupByCategory()],
    computation: () => 'idle',
  });
  private readyFile: File | null = null;
  protected readonly fileName = signal('');
  private readonly shareNowButton = viewChild<ElementRef<HTMLButtonElement>>('shareNowBtn');
  private readonly shareLinks = viewChild<ElementRef<HTMLElement>>('shareLinks');

  /** The message sent with the PDF; with prices it says they are FOB (delivery apart). */
  private readonly shareText = computed(() => {
    const { shareText, shareFob } = this.t().catalog;
    return this.showPrices() ? `${shareText} ${shareFob}` : shareText;
  });
  protected readonly whatsappHref = computed(() => whatsappLink(this.shareText()));
  protected readonly emailHref = computed(() =>
    emailLink(this.t().catalog.shareSubject, this.shareText()),
  );

  /** Makes the PDF and opens the device's share menu (WhatsApp, email, any app that takes files). */
  protected async share(): Promise<void> {
    const products = this.chosen();
    if (!products.length || this.busy()) return;
    const date = todayIso();
    this.busy.set(true);
    this.failed.set(false);
    let file: File;
    try {
      const blob = await this.pdf.catalog(
        products,
        this.showPrices(),
        date,
        this.groupByCategory(),
      );
      file = new File([blob], catalogFileName(date), { type: 'application/pdf' });
    } catch {
      this.failed.set(true);
      return;
    } finally {
      this.busy.set(false);
    }
    await this.offer(file);
  }

  /** Second tap, when the phone didn't let the share menu open after the PDF was made. */
  protected async shareNow(): Promise<void> {
    const file = this.readyFile;
    if (file) await this.offer(file);
  }

  private async offer(file: File): Promise<void> {
    this.readyFile = null;
    this.fileName.set(file.name);
    const outcome = await shareFile(this.document.defaultView?.navigator, file, this.shareText());
    if (outcome === 'needsTap') {
      this.readyFile = file;
      this.shareState.set('ready');
      this.focusLater(this.shareNowButton);
    } else if (outcome === 'unsupported' || outcome === 'failed') {
      this.pdf.download(file, file.name);
      this.shareState.set('links');
      this.focusLater(this.shareLinks);
    } else {
      this.shareState.set('idle');
    }
  }

  private focusLater(target: () => ElementRef<HTMLElement> | undefined): void {
    afterNextRender(() => target()?.nativeElement.focus(), { injector: this.injector });
  }

  protected async makePdf(open: boolean): Promise<void> {
    const products = this.chosen();
    if (!products.length || this.busy()) return;
    const tab = open ? this.document.defaultView?.open('', '_blank') : null;
    const date = todayIso();
    this.busy.set(true);
    this.failed.set(false);
    try {
      const blob = await this.pdf.catalog(
        products,
        this.showPrices(),
        date,
        this.groupByCategory(),
      );
      if (open) this.pdf.open(blob, tab ?? null);
      else this.pdf.download(blob, catalogFileName(date));
    } catch {
      tab?.close();
      this.failed.set(true);
    } finally {
      this.busy.set(false);
    }
  }
}

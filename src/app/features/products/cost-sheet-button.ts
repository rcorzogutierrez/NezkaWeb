import { Component, DOCUMENT, inject, input, output, signal } from '@angular/core';
import { LucideLoaderCircle, LucideLock, LucidePrinter } from '@lucide/angular';
import { AuthService } from '../../core/auth/auth.service';
import { todayIso } from '../../core/estimates/estimate';
import { I18nService } from '../../core/i18n/i18n.service';
import { costSheetFileName } from '../../core/pdf/cost-sheet';
import { PdfService } from '../../core/pdf/pdf.service';
import { categoryPdfName, cleanCategory } from '../../core/products/category';
import type { Product } from '../../core/products/product';
import type { ProductCosts } from '../../core/products/product-costs.service';

/**
 * "Costos y pesos": opens, in a new tab, the internal PDF with the cost, price and weights of
 * the listed products. Only administrators see it; the costs are never on customer documents.
 */
@Component({
  selector: 'app-cost-sheet-button',
  imports: [LucideLoaderCircle, LucideLock, LucidePrinter],
  host: { class: 'contents' },
  template: `
    @if (isAdmin()) {
      <button
        type="button"
        class="btn-secondary px-4"
        [title]="t().products.costSheet.hint"
        [attr.aria-busy]="busy()"
        [disabled]="busy() || !costs() || !products().length"
        (click)="print()"
      >
        @if (busy()) {
          <svg lucideLoaderCircle class="size-[1.125rem] animate-spin" aria-hidden="true"></svg>
        } @else {
          <svg lucidePrinter class="size-[1.125rem]" aria-hidden="true"></svg>
        }
        {{ t().products.costSheet.button }}
        <span
          class="inline-flex items-center gap-1 rounded-full bg-brand-100 px-2 py-0.5 text-xs font-semibold text-brand-800"
        >
          <svg lucideLock class="size-3" aria-hidden="true"></svg>
          {{ t().products.costSheet.private }}
        </span>
      </button>
    }
  `,
})
export class CostSheetButton {
  private readonly pdf = inject(PdfService);
  private readonly document = inject(DOCUMENT);
  private readonly i18n = inject(I18nService);
  protected readonly t = this.i18n.t;
  protected readonly isAdmin = inject(AuthService).isAdmin;

  /** Every product that matches the screen's filters, in the screen's order. */
  readonly products = input.required<readonly Product[]>();
  /** Private costs by product id; undefined until they are loaded. */
  readonly costs = input.required<ProductCosts | undefined>();
  /** What the list was narrowed to, such as "Bebidas · Activos"; empty for everything. */
  readonly scope = input('');
  /** Whether making the PDF failed (false again when it is tried once more). */
  readonly failed = output<boolean>();

  protected readonly busy = signal(false);

  protected async print(): Promise<void> {
    const products = this.products();
    const costs = this.costs();
    if (!this.isAdmin() || !costs || !products.length || this.busy()) return;
    // The tab opens on the click itself, or the browser would block it.
    const tab = this.document.defaultView?.open('', '_blank') ?? null;
    this.busy.set(true);
    this.failed.emit(false);
    try {
      const lang = this.i18n.language();
      const t = this.t().products.costSheet;
      const now = new Date();
      const locale = lang === 'es' ? 'es-US' : 'en-US';
      // Plain spaces: the PDF font has no narrow no-break space ("9:10 a. m.").
      const when = `${now.toLocaleDateString(locale, { dateStyle: 'long' })} · ${now.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })}`;
      const scope = [this.scope(), t.count(products.length)].filter(Boolean).join(' · ');
      const noCategory = this.t().products.categoryNone;
      const blob = await this.pdf.costSheet({
        products,
        costs,
        when: when.replace(/\s/g, ' '),
        scope: scope.replace(/\s/g, ' '),
        categoryName:
          lang === 'es' ? (c) => cleanCategory(c) || noCategory : (c) => categoryPdfName(c),
        text: t,
      });
      const file = new File([blob], costSheetFileName(todayIso(now), lang), {
        type: 'application/pdf',
      });
      this.pdf.open(file, tab);
    } catch {
      tab?.close();
      this.failed.emit(true);
    } finally {
      this.busy.set(false);
    }
  }
}

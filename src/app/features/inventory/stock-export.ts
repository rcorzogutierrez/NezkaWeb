import {
  Component,
  DOCUMENT,
  type ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import {
  LucideLoaderCircle,
  LucideMail,
  LucideMessageCircle,
  LucidePrinter,
  LucideShare2,
} from '@lucide/angular';
import { todayIso } from '../../core/estimates/estimate';
import { I18nService } from '../../core/i18n/i18n.service';
import type { StockRow } from '../../core/inventory/inventory';
import { PdfService } from '../../core/pdf/pdf.service';
import { emailLink, shareFile, whatsappLink } from '../../core/pdf/share';
import { stockListFileName } from '../../core/pdf/stock-list';
import { FormAlert } from '../../shared/ui/form-alert';

/**
 * "Print / PDF" and "Share" for the stock on screen: every row that matches the filters, not
 * only the page shown. Laid out inside the parent's flex row (the host is `display: contents`).
 */
@Component({
  selector: 'app-stock-export',
  imports: [
    LucideLoaderCircle,
    LucideMail,
    LucideMessageCircle,
    LucidePrinter,
    LucideShare2,
    FormAlert,
  ],
  host: { class: 'contents' },
  template: `
    <div
      class="grid grid-cols-2 gap-2 max-sm:w-full sm:ml-auto sm:flex sm:items-center"
      role="group"
      [attr.aria-label]="t().inventory.exportLabel"
    >
      <p class="text-sm text-ink-muted max-sm:order-last max-sm:col-span-2 max-sm:text-center">
        {{ t().inventory.exportScope(rows().length) }}
      </p>
      <button
        type="button"
        class="btn-secondary px-3 whitespace-nowrap sm:px-4"
        [disabled]="busy() || !rows().length"
        (click)="print()"
      >
        @if (busy() === 'print') {
          <svg lucideLoaderCircle class="size-[1.125rem] animate-spin" aria-hidden="true"></svg>
        } @else {
          <svg lucidePrinter class="size-[1.125rem]" aria-hidden="true"></svg>
        }
        {{ t().inventory.print }}
      </button>
      <button
        type="button"
        class="btn-secondary px-3 whitespace-nowrap sm:px-4"
        [disabled]="busy() || !rows().length"
        (click)="share()"
      >
        @if (busy() === 'share') {
          <svg lucideLoaderCircle class="size-[1.125rem] animate-spin" aria-hidden="true"></svg>
        } @else {
          <svg lucideShare2 class="size-[1.125rem]" aria-hidden="true"></svg>
        }
        {{ t().inventory.share }}
      </button>
    </div>

    <div aria-live="polite" class="basis-full empty:hidden">
      @if (busy()) {
        <p class="sr-only">{{ t().inventory.exportBusy }}</p>
      }
      @if (failed()) {
        <app-form-alert>{{ t().inventory.exportFailed }}</app-form-alert>
      }
    </div>

    @switch (shareState()) {
      @case ('ready') {
        <div
          class="flex basis-full flex-wrap items-center justify-between gap-3 rounded-xl bg-brand-50 p-4"
          role="group"
          aria-labelledby="stock-share-ready"
        >
          <p id="stock-share-ready" class="text-sm text-ink">{{ t().inventory.shareReady }}</p>
          <button #shareNowBtn type="button" class="btn-primary max-sm:w-full" (click)="shareNow()">
            <svg lucideShare2 class="size-4" aria-hidden="true"></svg>
            {{ t().inventory.shareNow }}
          </button>
        </div>
      }
      @case ('links') {
        <div
          #shareLinks
          tabindex="-1"
          class="flex basis-full flex-wrap items-center justify-between gap-3 rounded-xl bg-brand-50 p-4 outline-hidden"
          role="group"
          aria-labelledby="stock-share-links"
        >
          <p id="stock-share-links" class="max-w-[70ch] text-sm text-ink">
            {{ t().inventory.shareDownloaded(fileName()) }}
          </p>
          <div class="grid gap-2 max-sm:w-full sm:grid-cols-2">
            <a class="btn-secondary px-4" [href]="whatsappHref()" target="_blank" rel="noopener">
              <svg lucideMessageCircle class="size-4" aria-hidden="true"></svg>
              {{ t().inventory.shareWhatsapp }}
            </a>
            <a class="btn-secondary px-4" [href]="emailHref()">
              <svg lucideMail class="size-4" aria-hidden="true"></svg>
              {{ t().inventory.shareEmail }}
            </a>
          </div>
        </div>
      }
    }
  `,
})
export class StockExport {
  private readonly pdf = inject(PdfService);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  protected readonly t = inject(I18nService).t;

  /** Every row that matches the screen's filters, in the screen's order. */
  readonly rows = input.required<readonly StockRow[]>();
  /** What the screen was narrowed to, in English, for the PDF's heading. */
  readonly scope = input('');

  protected readonly busy = signal<'print' | 'share' | null>(null);
  protected readonly failed = signal(false);

  /** Like the price list: 'ready' when the phone wants a second tap, 'links' where files can't be shared. */
  protected readonly shareState = linkedSignal<unknown[], 'idle' | 'ready' | 'links'>({
    source: () => [this.rows()],
    computation: () => 'idle',
  });
  private readyFile: File | null = null;
  protected readonly fileName = signal('');
  private readonly shareNowButton = viewChild<ElementRef<HTMLButtonElement>>('shareNowBtn');
  private readonly shareLinks = viewChild<ElementRef<HTMLElement>>('shareLinks');

  protected readonly whatsappHref = computed(() => whatsappLink(this.t().inventory.shareText));
  protected readonly emailHref = computed(() =>
    emailLink(this.t().inventory.shareSubject, this.t().inventory.shareText),
  );

  private async build(kind: 'print' | 'share'): Promise<File | null> {
    const rows = this.rows();
    if (!rows.length || this.busy()) return null;
    const now = new Date();
    const date = todayIso(now);
    const time = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    this.busy.set(kind);
    this.failed.set(false);
    try {
      const blob = await this.pdf.stockList({ rows, date, time, scope: this.scope() });
      return new File([blob], stockListFileName(date), { type: 'application/pdf' });
    } catch {
      this.failed.set(true);
      return null;
    } finally {
      this.busy.set(null);
    }
  }

  /** Opens the PDF in a new tab, where it can be printed or saved. */
  protected async print(): Promise<void> {
    if (!this.rows().length || this.busy()) return;
    // The tab opens on the click itself, or the browser would block it.
    const tab = this.document.defaultView?.open('', '_blank') ?? null;
    const file = await this.build('print');
    if (!file) {
      tab?.close();
      return;
    }
    this.pdf.open(file, tab);
  }

  /** Makes the PDF and opens the device's share menu (WhatsApp, email, any app that takes files). */
  protected async share(): Promise<void> {
    const file = await this.build('share');
    if (file) await this.offer(file);
  }

  /** Second tap, when the phone didn't let the share menu open after the PDF was made. */
  protected async shareNow(): Promise<void> {
    const file = this.readyFile;
    if (file) await this.offer(file);
  }

  private async offer(file: File): Promise<void> {
    this.readyFile = null;
    this.fileName.set(file.name);
    const outcome = await shareFile(
      this.document.defaultView?.navigator,
      file,
      this.t().inventory.shareText,
    );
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
}

import {
  Component,
  DOCUMENT,
  type ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  LucideCheck,
  LucideCopy,
  LucideExternalLink,
  LucideImage,
  LucideFileDown,
  LucideLoaderCircle,
  LucideMail,
  LucideMessageCircle,
  LucidePencil,
  LucideShare2,
  LucideType,
} from '@lucide/angular';
import { todayIso } from '../../core/estimates/estimate';
import { I18nService } from '../../core/i18n/i18n.service';
import { PdfService } from '../../core/pdf/pdf.service';
import { emailLink, shareFile, whatsappLink } from '../../core/pdf/share';
import {
  type Produce,
  type ProduceCategory,
  priceListFileName,
  priceListItems,
} from '../../core/produce/produce';
import { ProduceService } from '../../core/produce/produce.service';
import { whatsappMessages } from '../../core/produce/whatsapp';
import { formatMoney } from '../../core/products/product';
import { FormAlert } from '../../shared/ui/form-alert';
import { DEFAULT_PAGE_SIZE, Paginator, pageSlice } from '../../shared/ui/paginator';

/**
 * Download or share today's price list of fresh produce: as a PDF, as one compact picture for
 * WhatsApp, or as emoji text split in short WhatsApp messages.
 */
@Component({
  selector: 'app-price-list-page',
  imports: [
    RouterLink,
    LucideCheck,
    LucideCopy,
    LucideExternalLink,
    LucideImage,
    LucideFileDown,
    LucideLoaderCircle,
    LucideMail,
    LucideMessageCircle,
    LucidePencil,
    LucideShare2,
    LucideType,
    FormAlert,
    Paginator,
  ],
  templateUrl: './price-list-page.html',
})
export class PriceListPage {
  private readonly pdf = inject(PdfService);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  protected readonly t = inject(I18nService).t;

  private readonly live = inject(ProduceService).watchAll();
  protected readonly items = this.live.items;
  protected readonly loadFailed = this.live.error;

  protected readonly includeUnpriced = signal(false);

  /** What the PDF will hold, in print order. */
  protected readonly chosen = computed(() =>
    priceListItems(this.items() ?? [], this.includeUnpriced()),
  );
  protected readonly leftOut = computed(() =>
    this.includeUnpriced()
      ? 0
      : priceListItems(this.items() ?? [], true).length - this.chosen().length,
  );
  /** The page of the preview shown; the PDF, picture and text always hold every item. */
  protected readonly previewPage = signal(1);
  protected readonly previewSize = signal<number>(DEFAULT_PAGE_SIZE);
  /** The chosen items of the preview page, by group. */
  protected readonly groups = computed(() => {
    const groups: { category: ProduceCategory; items: Produce[] }[] = [];
    for (const item of pageSlice(this.chosen(), this.previewPage(), this.previewSize())) {
      const last = groups.at(-1);
      if (last?.category === item.category) last.items.push(item);
      else groups.push({ category: item.category, items: [item] });
    }
    return groups;
  });

  protected readonly money = formatMoney;

  protected readonly busy = signal(false);
  /** What is being made while `busy`, for the spinner on the right button. */
  protected readonly making = signal<'pdf' | 'png'>('pdf');
  protected readonly failed = signal(false);

  /** Like the catalog: 'ready' when the phone wants a second tap, 'links' where files can't be shared. */
  protected readonly shareState = linkedSignal<unknown[], 'idle' | 'ready' | 'links'>({
    source: () => [this.chosen()],
    computation: () => 'idle',
  });
  private readyFile: File | null = null;
  private readyText = '';
  protected readonly fileName = signal('');
  private readonly shareNowButton = viewChild<ElementRef<HTMLButtonElement>>('shareNowBtn');
  private readonly shareLinks = viewChild<ElementRef<HTMLElement>>('shareLinks');

  protected readonly whatsappHref = computed(() => whatsappLink(this.t().produce.list.shareText));
  protected readonly emailHref = computed(() =>
    emailLink(this.t().produce.list.shareSubject, this.t().produce.list.shareText),
  );

  /** The WhatsApp text: a heading, then one short message per group. */
  protected readonly messages = computed(() => whatsappMessages(this.chosen(), todayIso()));
  protected readonly showText = signal(false);
  /** Which message (or 'all') was just copied, to say so on its button. */
  protected readonly copied = linkedSignal<unknown[], number | 'all' | null>({
    source: () => [this.messages()],
    computation: () => null,
  });
  protected readonly copyFailed = signal(false);
  private readonly textHeading = viewChild<ElementRef<HTMLElement>>('textHeading');

  private async build(kind: 'pdf' | 'png' = 'pdf'): Promise<File | null> {
    const items = this.chosen();
    if (!items.length || this.busy()) return null;
    const date = todayIso();
    this.making.set(kind);
    this.busy.set(true);
    this.failed.set(false);
    try {
      if (kind === 'png') {
        const blob = await this.pdf.priceListImage(items, date);
        return new File([blob], priceListFileName(date, 'png'), { type: 'image/png' });
      }
      const blob = await this.pdf.priceList(items, date);
      return new File([blob], priceListFileName(date), { type: 'application/pdf' });
    } catch {
      this.failed.set(true);
      return null;
    } finally {
      this.busy.set(false);
    }
  }

  protected async makePdf(open: boolean): Promise<void> {
    if (!this.chosen().length || this.busy()) return;
    // The tab opens on the click itself, or the browser would block it.
    const tab = open ? this.document.defaultView?.open('', '_blank') : null;
    const file = await this.build();
    if (!file) {
      tab?.close();
      return;
    }
    if (open) this.pdf.open(file, tab ?? null);
    else this.pdf.download(file, file.name);
  }

  /** Makes the PDF and opens the device's share menu (WhatsApp, email, any app that takes files). */
  protected async share(): Promise<void> {
    const file = await this.build();
    if (file) await this.offer(file);
  }

  /** Makes the compact picture and opens the share menu, where WhatsApp shows it as a photo. */
  protected async shareImage(): Promise<void> {
    const file = await this.build('png');
    if (file) await this.offer(file, this.t().produce.list.imageShareText);
  }

  protected toggleText(): void {
    this.showText.update((v) => !v);
    if (this.showText()) this.focusLater(this.textHeading);
  }

  /** Copies one message, or all of them in one text (a blank line between messages). */
  protected async copy(index: number | 'all'): Promise<void> {
    this.copyFailed.set(false);
    const text = index === 'all' ? this.messages().join('\n\n') : this.messages()[index];
    try {
      await this.document.defaultView?.navigator.clipboard.writeText(text);
      this.copied.set(index);
    } catch {
      this.copied.set(null);
      this.copyFailed.set(true);
    }
  }

  /**
   * Sends one message, or all of them, straight to the phone's share menu (WhatsApp included).
   * Where the browser has no share menu (most computers), WhatsApp opens with the text typed in.
   */
  protected async shareText(index: number | 'all'): Promise<void> {
    const text = index === 'all' ? this.messages().join('\n\n') : this.messages()[index];
    const win = this.document.defaultView;
    const nav = win?.navigator;
    if (nav && typeof nav.share === 'function') {
      try {
        await nav.share({ text });
      } catch {
        // Closed without picking an app, or the app failed: nothing to undo.
      }
      return;
    }
    win?.open(whatsappLink(text), '_blank', 'noopener');
  }

  /** Second tap, when the phone didn't let the share menu open after the PDF was made. */
  protected async shareNow(): Promise<void> {
    const file = this.readyFile;
    if (file) await this.offer(file, this.readyText);
  }

  private async offer(file: File, text = this.t().produce.list.shareText): Promise<void> {
    this.readyFile = null;
    this.fileName.set(file.name);
    const outcome = await shareFile(this.document.defaultView?.navigator, file, text);
    if (outcome === 'needsTap') {
      this.readyFile = file;
      this.readyText = text;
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

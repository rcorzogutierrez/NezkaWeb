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
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  LucideCalendar,
  LucideCamera,
  LucideCheck,
  LucideCopy,
  LucideExternalLink,
  LucideFileDown,
  LucideLoaderCircle,
  LucideMail,
  LucideMessageCircle,
  LucidePencil,
  LucideShare2,
  LucideX,
} from '@lucide/angular';
import { displayDate, todayIso } from '../../core/estimates/estimate';
import { I18nService } from '../../core/i18n/i18n.service';
import {
  ARRIVAL_RANGES,
  type ArrivalRange,
  arrivalSpan,
  isArrivalRange,
} from '../../core/inventory/arrivals';
import { InventoryService } from '../../core/inventory/inventory.service';
import { PdfService } from '../../core/pdf/pdf.service';
import { emailLink, shareFile, whatsappLink } from '../../core/pdf/share';
import {
  type Produce,
  type ProduceCategory,
  priceListFileName,
  priceListItems,
} from '../../core/produce/produce';
import { ProduceService } from '../../core/produce/produce.service';
import { LABELED_PHOTO, SHARE_PHOTOS_MAX, sharePhotoName } from '../../core/produce/share-photo';
import { ProducePhotos } from '../../core/produce/produce-photos.service';
import { whatsappMessages } from '../../core/produce/whatsapp';
import { formatMoney } from '../../core/products/product';
import { FormAlert } from '../../shared/ui/form-alert';
import { DEFAULT_PAGE_SIZE, Paginator, pageSlice } from '../../shared/ui/paginator';

/** Where the items marked to send their photos wait, so a reload of the tab keeps them. */
const MARKED_KEY = 'nezka.priceList.sendPhotos';

/**
 * Download or share today's price list of fresh produce: as a PDF, or as emoji text for WhatsApp
 * that always goes whole, so customers see every item. The list can keep only what came in
 * (goods received) on some days, and items can carry photos that are sent after the text.
 */
@Component({
  selector: 'app-price-list-page',
  imports: [
    RouterLink,
    LucideCalendar,
    LucideCamera,
    LucideCheck,
    LucideCopy,
    LucideExternalLink,
    LucideFileDown,
    LucideLoaderCircle,
    LucideMail,
    LucideMessageCircle,
    LucidePencil,
    LucideShare2,
    LucideX,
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

  private readonly inventory = inject(InventoryService);
  private readonly language = inject(I18nService).language;

  protected readonly includeUnpriced = signal(false);

  /** `?arrived=today` (from Inventory) opens the list with only what came in today. */
  readonly arrived = input<string>();
  protected readonly ranges = ARRIVAL_RANGES;
  protected readonly arrivedOnly = linkedSignal(() => isArrivalRange(this.arrived()));
  protected readonly range = linkedSignal<ArrivalRange>(() => {
    const asked = this.arrived();
    return isArrivalRange(asked) ? asked : 'today';
  });
  protected readonly pickedDay = signal(todayIso());
  /** The days asked for, while the list keeps only what came in. */
  protected readonly span = computed(() =>
    this.arrivedOnly() ? arrivalSpan(this.range(), new Date(), this.pickedDay()) : undefined,
  );
  protected readonly arrivedIds = resource({
    params: () => this.span(),
    loader: ({ params }) => this.inventory.arrivedIds(params),
  });
  protected readonly spanText = computed(() => {
    const span = this.span();
    if (!span) return '';
    const lang = this.language();
    return this.t().produce.list.arrivedSpan(
      displayDate(span.from, lang),
      displayDate(span.to, lang),
    );
  });

  /** Active items, with or without the ones that have no price, and only what came in if asked. */
  private pick(includeUnpriced: boolean): readonly Produce[] {
    const all = priceListItems(this.items() ?? [], includeUnpriced);
    if (!this.arrivedOnly()) return all;
    const ids = this.arrivedIds.hasValue() ? this.arrivedIds.value() : new Set<string>();
    return all.filter((p) => ids.has(p.id));
  }

  /** What the PDF will hold, in print order. */
  protected readonly chosen = computed(() => this.pick(this.includeUnpriced()));
  protected readonly leftOut = computed(() =>
    this.includeUnpriced() ? 0 : this.pick(true).length - this.chosen().length,
  );

  protected setRange(range: ArrivalRange): void {
    this.range.set(range);
    this.previewPage.set(1);
  }

  protected setArrivedOnly(on: boolean): void {
    this.arrivedOnly.set(on);
    this.previewPage.set(1);
  }

  protected pickDay(value: string): void {
    if (value) this.pickedDay.set(value);
    this.previewPage.set(1);
  }

  // Photos: kept with each item for every user (Produce > item > Fotos). Here the person marks
  // which items send theirs; a photo taken here is kept with the item and marked at once.
  private readonly produce = inject(ProduceService);
  private readonly adder = inject(ProducePhotos);
  private readonly labeledPhoto = inject(LABELED_PHOTO);
  private readonly session = this.document.defaultView?.sessionStorage;
  /** Ids of the items whose photos go with the text. */
  protected readonly marked = signal<ReadonlySet<string>>(this.loadMarked());
  protected readonly photosBusy = signal<string | null>(null);
  protected readonly photoNotice = signal<
    | 'failed'
    | 'full'
    | 'duplicate'
    | 'downloaded'
    | 'shareFailed'
    | 'notReady'
    | 'copiedTextOnly'
    | null
  >(null);
  protected readonly maxPhotos = SHARE_PHOTOS_MAX;

  /** The photos that go out: of the marked items on the list, in the order of the list. */
  protected readonly sentPhotos = computed(() => {
    const marked = this.marked();
    return this.chosen()
      .filter((item) => marked.has(item.id))
      .flatMap((item) => (item.photos ?? []).map((photo, i) => ({ item, photo, n: i + 1 })))
      .slice(0, SHARE_PHOTOS_MAX);
  });
  private readonly withPhotos = computed(
    () => new Set(this.sentPhotos().map(({ item }) => item.id)),
  );

  /** The files to send, made ahead (read, name stamped) so the share opens on the tap itself. */
  private readonly files = resource({
    params: () => this.sentPhotos().map(({ item, photo, n }) => ({ item, photo, n })),
    loader: async ({ params }) => {
      const files: File[] = [];
      for (const { item, photo, n } of params) {
        const blob = await this.produce.photoBlob(photo.id);
        if (!blob) continue;
        const label = item.unit ? `${item.name} ${item.unit}` : item.name;
        files.push(await this.labeledPhoto(blob, label, sharePhotoName(item.name, n)));
      }
      return files;
    },
  });
  protected readonly filesReady = computed(
    () => !this.sentPhotos().length || (this.files.hasValue() && !this.files.isLoading()),
  );

  private loadMarked(): ReadonlySet<string> {
    try {
      const ids: unknown = JSON.parse(this.session?.getItem(MARKED_KEY) ?? '[]');
      return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []);
    } catch {
      return new Set();
    }
  }

  private setMarked(next: ReadonlySet<string>): void {
    this.marked.set(next);
    try {
      this.session?.setItem(MARKED_KEY, JSON.stringify([...next]));
    } catch {
      // Storage turned off: the marks last while the page is open.
    }
  }

  protected toggleSend(item: Produce, on: boolean): void {
    const next = new Set(this.marked());
    if (on) next.add(item.id);
    else next.delete(item.id);
    this.setMarked(next);
    this.photoNotice.set(null);
  }

  /** A photo taken or picked here: kept with the item for everyone, and marked to send. */
  protected async addPhotos(item: Produce, event: Event): Promise<void> {
    const field = event.target as HTMLInputElement;
    const picked = [...(field.files ?? [])];
    field.value = '';
    if (!picked.length) return;
    this.photoNotice.set(null);
    this.photosBusy.set(item.id);
    try {
      const result = await this.adder.add(item.id, picked);
      if (result.ids.length) this.toggleSend(item, true);
      if (result.failed) this.photoNotice.set('failed');
      else if (result.full) this.photoNotice.set('full');
      else if (result.duplicates) this.photoNotice.set('duplicate');
    } finally {
      this.photosBusy.set(null);
    }
  }

  /**
   * One tap: the marked photos with the whole list as their text, to one chat. Where the browser
   * can't share files (most computers), the photos download and WhatsApp opens with the text.
   */
  protected async shareWithPhotos(): Promise<void> {
    const files = this.files.hasValue() ? this.files.value() : [];
    if (!this.filesReady() || !files.length) {
      this.photoNotice.set('notReady');
      return;
    }
    this.photoNotice.set(null);
    const text = this.text();
    const win = this.document.defaultView;
    const nav = win?.navigator;
    let canShare: boolean;
    try {
      canShare = !!nav && typeof nav.share === 'function' && !!nav.canShare?.({ files, text });
    } catch {
      canShare = false;
    }
    if (!canShare) {
      for (const file of files) this.pdf.download(file, file.name);
      win?.open(whatsappLink(text), '_blank', 'noopener');
      this.photoNotice.set('downloaded');
      return;
    }
    try {
      await nav!.share({ files, text });
    } catch (e) {
      if ((e as { name?: unknown } | null)?.name !== 'AbortError') {
        this.photoNotice.set('shareFailed');
      }
    }
  }

  /** The page of the preview shown; the PDF and text always hold every item. */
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

  /** The WhatsApp text: a heading, then each group, a blank line between them. */
  protected readonly text = computed(() =>
    whatsappMessages(this.chosen(), todayIso(), {
      arrived: this.arrivedOnly(),
      withPhotos: this.withPhotos(),
    }).join('\n\n'),
  );
  /** True right after the text was copied, to say so on the button. */
  protected readonly copied = linkedSignal<unknown[], boolean>({
    source: () => [this.text()],
    computation: () => false,
  });
  protected readonly copyFailed = signal(false);

  private async build(): Promise<File | null> {
    const items = this.chosen();
    if (!items.length || this.busy()) return null;
    const date = todayIso();
    this.busy.set(true);
    this.failed.set(false);
    try {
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

  /**
   * Whether "Copy" also takes the first photo. Only on phones and tablets: there WhatsApp pastes
   * the photo with the list as its caption. On a computer, WhatsApp (Web and app) pastes only the
   * photo and drops the text, so there it copies the text and the photos go with "Share".
   */
  protected readonly copiesPhoto =
    this.document.defaultView?.matchMedia?.('(pointer: coarse)').matches ?? false;

  /** Copies the whole WhatsApp text (and, on phones, the first photo with it). */
  protected async copy(): Promise<void> {
    this.copyFailed.set(false);
    this.photoNotice.set(null);
    const clipboard = this.document.defaultView?.navigator.clipboard;
    const photo = this.files.hasValue() ? this.files.value()[0] : undefined;
    if (this.copiesPhoto && photo && this.sentPhotos().length) {
      try {
        await this.copyWithPhoto(this.text(), photo);
        this.copied.set(true);
        return;
      } catch {
        // This browser copies text only: fall through, and say the photo stayed out.
      }
      this.photoNotice.set('copiedTextOnly');
    }
    try {
      await clipboard?.writeText(this.text());
      this.copied.set(true);
    } catch {
      this.copied.set(false);
      this.copyFailed.set(true);
      this.photoNotice.set(null);
    }
  }

  /**
   * The text and the first photo in one copy, as when a photo with its caption is copied on the
   * phone: pasted in WhatsApp, the photo comes with the list as its text. Browsers only copy
   * images as PNG, and only one at a time.
   */
  private async copyWithPhoto(text: string, photo: Blob): Promise<void> {
    const win = this.document.defaultView;
    const Item = (win as (Window & { ClipboardItem?: typeof ClipboardItem }) | null)?.ClipboardItem;
    const clipboard = win?.navigator.clipboard;
    if (!Item || !clipboard?.write || !Item.supports?.('image/png')) {
      throw new Error('unsupported');
    }
    // Promises keep the tap's permission while the PNG is made (Safari needs this).
    await clipboard.write([
      new Item({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'image/png': this.toPng(photo),
      }),
    ]);
  }

  private async toPng(photo: Blob): Promise<Blob> {
    const bitmap = await createImageBitmap(photo);
    const canvas = this.document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
    bitmap.close();
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!png) throw new Error('png');
    return png;
  }

  /**
   * Sends the whole text straight to the phone's share menu (WhatsApp included).
   * Where the browser has no share menu (most computers), WhatsApp opens with the text typed in.
   */
  protected async shareText(): Promise<void> {
    const text = this.text();
    const win = this.document.defaultView;
    const nav = win?.navigator;
    if (nav && typeof nav.share === 'function') {
      try {
        await nav.share({ text });
      } catch {
        // Closed without picking an app, or the app failed: nothing to undo.
      }
    } else {
      win?.open(whatsappLink(text), '_blank', 'noopener');
    }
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

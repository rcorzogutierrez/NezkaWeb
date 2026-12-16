import {
  Component,
  DOCUMENT,
  DestroyRef,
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
  LucideCircleCheck,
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
import { SHARE_PHOTO_STORE, type StoredSharePhoto } from '../../core/produce/share-photo-store';
import { whatsappMessages } from '../../core/produce/whatsapp';
import { formatMoney } from '../../core/products/product';
import { FormAlert } from '../../shared/ui/form-alert';
import { DEFAULT_PAGE_SIZE, Paginator, pageSlice } from '../../shared/ui/paginator';

/** A photo picked for an item, ready to send; it stays on this device only. */
interface SharePhoto extends StoredSharePhoto {
  readonly url: string;
}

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
    LucideCircleCheck,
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

  // Photos: picked per item, made small here, and sent after the text. Never sent to Firebase:
  // they wait in this browser, so they survive the phone reloading the tab after WhatsApp.
  private readonly labeledPhoto = inject(LABELED_PHOTO);
  private readonly photoStore = inject(SHARE_PHOTO_STORE);
  private nextKey = Date.now();
  /** Step 1 (the text) went to an app: step 2 (the photos) is next. */
  protected readonly textSent = signal(this.photoStore.textSent());
  private readonly photosStepButton = viewChild<ElementRef<HTMLButtonElement>>('photosStepBtn');
  protected readonly photos = signal<readonly SharePhoto[]>([]);
  protected readonly photosBusy = signal(false);
  protected readonly photoNotice = signal<'failed' | 'full' | 'downloaded' | 'shareFailed' | null>(
    null,
  );
  protected readonly maxPhotos = SHARE_PHOTOS_MAX;
  protected readonly photosByItem = computed(() => {
    const map = new Map<string, SharePhoto[]>();
    for (const photo of this.photos()) {
      const list = map.get(photo.produceId);
      if (list) list.push(photo);
      else map.set(photo.produceId, [photo]);
    }
    return map;
  });
  /** The photos that go out: of the items on the list, in the order of the list. */
  protected readonly sentPhotos = computed(() => {
    const byItem = this.photosByItem();
    return this.chosen().flatMap((item) => byItem.get(item.id) ?? []);
  });
  private readonly withPhotos = computed(
    () => new Set(this.sentPhotos().map((photo) => photo.produceId)),
  );

  protected async addPhotos(item: Produce, event: Event): Promise<void> {
    const field = event.target as HTMLInputElement;
    const files = [...(field.files ?? [])];
    field.value = '';
    if (!files.length) return;
    this.photoNotice.set(null);
    this.photosBusy.set(true);
    try {
      for (const file of files) {
        if (this.photos().length >= SHARE_PHOTOS_MAX) {
          this.photoNotice.set('full');
          break;
        }
        const n = (this.photosByItem().get(item.id)?.length ?? 0) + 1;
        const label = item.unit ? `${item.name} ${item.unit}` : item.name;
        try {
          const ready = await this.labeledPhoto(file, label, sharePhotoName(item.name, n));
          const photo: SharePhoto = {
            key: this.nextKey++,
            produceId: item.id,
            name: item.name,
            file: ready,
            url: URL.createObjectURL(ready),
          };
          this.photos.update((list) => [...list, photo]);
          this.markTextSent(false);
          void this.photoStore.put(photo).catch(() => undefined);
        } catch {
          this.photoNotice.set('failed');
        }
      }
    } finally {
      this.photosBusy.set(false);
    }
  }

  protected removePhoto(photo: SharePhoto): void {
    URL.revokeObjectURL(photo.url);
    this.photos.update((list) => list.filter((p) => p.key !== photo.key));
    this.photoNotice.set(null);
    this.markTextSent(false);
    void this.photoStore.remove(photo.key).catch(() => undefined);
  }

  private markTextSent(sent: boolean): void {
    this.textSent.set(sent);
    this.photoStore.setTextSent(sent);
  }

  /** Brings step 2 into view and onto the keyboard, so the photos are the obvious next tap. */
  private focusPhotosStep(): void {
    afterNextRender(
      () => {
        const button = this.photosStepButton()?.nativeElement;
        button?.focus({ preventScroll: true });
        button?.scrollIntoView({ block: 'center' });
      },
      { injector: this.injector },
    );
  }

  /** Opens the share menu with the photos; where it can't, downloads them to attach by hand. */
  protected async sharePhotos(): Promise<void> {
    const files = this.sentPhotos().map((photo) => photo.file);
    if (!files.length) return;
    this.photoNotice.set(null);
    const nav = this.document.defaultView?.navigator;
    let canShare: boolean;
    try {
      canShare = !!nav && typeof nav.share === 'function' && !!nav.canShare?.({ files });
    } catch {
      canShare = false;
    }
    if (!canShare) {
      for (const file of files) this.pdf.download(file, file.name);
      this.photoNotice.set('downloaded');
      return;
    }
    try {
      await nav!.share({ files });
    } catch (e) {
      if ((e as { name?: unknown } | null)?.name !== 'AbortError') {
        this.photoNotice.set('shareFailed');
      }
    }
  }

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      for (const photo of this.photos()) URL.revokeObjectURL(photo.url);
    });
    void this.restorePhotos();
  }

  /** Photos of this tab kept on the device, as when the phone reloaded the page after WhatsApp. */
  private async restorePhotos(): Promise<void> {
    let kept: readonly StoredSharePhoto[];
    try {
      kept = await this.photoStore.load();
    } catch {
      return;
    }
    if (!kept.length) {
      if (this.textSent()) this.markTextSent(false);
      return;
    }
    this.nextKey = Math.max(this.nextKey, ...kept.map((photo) => photo.key + 1));
    this.photos.update((list) => [
      ...kept.map((photo) => ({ ...photo, url: URL.createObjectURL(photo.file) })),
      ...list,
    ]);
    if (this.textSent()) this.focusPhotosStep();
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

  /** Copies the whole WhatsApp text. */
  protected async copy(): Promise<void> {
    this.copyFailed.set(false);
    try {
      await this.document.defaultView?.navigator.clipboard.writeText(this.text());
      this.copied.set(true);
    } catch {
      this.copied.set(false);
      this.copyFailed.set(true);
    }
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
        return;
      }
    } else {
      win?.open(whatsappLink(text), '_blank', 'noopener');
    }
    if (this.sentPhotos().length) {
      this.markTextSent(true);
      this.focusPhotosStep();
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

import { DOCUMENT } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  resource,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  FormField,
  FormRoot,
  form,
  maxLength,
  required,
  submit,
  validate,
} from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';
import {
  LucideArrowLeft,
  LucideCheck,
  LucideChevronDown,
  LucideChevronLeft,
  LucideChevronRight,
  LucideDollarSign,
  LucideGlobe,
  LucideImagePlus,
  LucideLoaderCircle,
  LucideLock,
  LucideTriangleAlert,
  LucideNotebookPen,
  LucidePackage,
  LucideScanBarcode,
  LucideTrash2,
  LucideTruck,
  LucideUpload,
  LucideX,
  LucideZoomIn,
} from '@lucide/angular';
import { SaveShortcut } from '../../shared/ui/save-shortcut';
import { type ErrorKey, errorKey } from '../../core/auth/auth-errors';
import { AuthService } from '../../core/auth/auth.service';
import { I18nService } from '../../core/i18n/i18n.service';
import type { Messages } from '../../core/i18n/messages.es';
import { UnsavedChanges } from '../../core/session/unsaved-changes.service';
import { rememberOpenRecord } from '../../core/usage/usage.service';
import { PhotoError, preparePhoto } from '../../core/products/photo';
import {
  ALLERGENS,
  type Allergen,
  EXTRA_PHOTOS,
  EXTRA_PHOTO_FIELDS,
  type ExtraPhoto,
  PRODUCT_MAX_LENGTH,
  PRODUCT_TEXT_FIELDS,
  type Product,
  type ProductData,
  type ProductTextField,
  WEIGHT_UNITS,
  type WeightUnit,
  normalizeUpc,
  formatMoney,
  parseWeight,
  weightText,
  parsePrice,
  priceText,
  replaceProduct,
  unitPrice,
  unitPriceFromBox,
  upcPendingInNotes,
  withoutUpcPending,
} from '../../core/products/product';
import { ProductCostsService } from '../../core/products/product-costs.service';
import {
  type ExtraPhotoChanges,
  type PhotoChange,
  ProductsService,
} from '../../core/products/products.service';
import { canonicalCategory, categoryNames } from '../../core/products/category';
import { filterProducts, listQueryParams, readListFilter } from '../../core/products/list-filter';
import { convertWeight, formatWeight } from '../../core/estimates/weight';
import {
  SIZE_KINDS,
  type SizeKind,
  formatAmount,
  parseSizeValue,
  readSize,
  ozAsMillilitres,
  sizeConversions,
  sizeText,
} from '../../core/products/size';
import { FormAlert } from '../../shared/ui/form-alert';
import { NoticeService } from '../../shared/ui/notice.service';
import { pageSizeOf } from '../../shared/ui/paginator';
import { TextField } from '../../shared/ui/text-field';

/** What the form edits: like ProductData, but the price is the text typed. */
type ProductModel = Record<ProductTextField, string> & {
  price: string;
  unitPrice: string;
  /** True once the price per unit was typed by hand; else it follows price per box ÷ pack. */
  unitManual: boolean;
  /** Box weight as typed, and the unit it was typed in. */
  weight: string;
  weightUnit: WeightUnit;
  /** Unit of the size; with a real unit `size` holds just the number. */
  sizeUnit: SizeKind;
  active: boolean;
  /** Allergens the pack lists, for the website. */
  allergens: Allergen[];
  /** Private cost per box, as typed; only administrators see it. Saved apart from the product. */
  cost: string;
};

/** Size and unit for the form: the stored ones, or read from the text of older products. */
function sizeModel(p?: Product | null): Pick<ProductModel, 'size' | 'sizeUnit'> {
  if (!p) return { size: '', sizeUnit: 'oz' };
  if (p.sizeUnit && p.sizeUnit !== 'text' && p.sizeValue > 0) {
    return { size: formatAmount(p.sizeValue).replace(/,/g, ''), sizeUnit: p.sizeUnit };
  }
  if (p.sizeUnit === 'text') return { size: p.size, sizeUnit: 'text' };
  const read = readSize(p.size);
  if (read.kind === 'one' || read.kind === 'two') {
    return { size: String(read.value), sizeUnit: read.unit };
  }
  return { size: p.size, sizeUnit: p.size.trim() ? 'text' : 'oz' };
}

function toModel(p?: Product | null, cost = 0): ProductModel {
  const text = Object.fromEntries(PRODUCT_TEXT_FIELDS.map((f) => [f, p?.[f] ?? ''])) as Record<
    ProductTextField,
    string
  >;
  return {
    ...text,
    price: priceText(p?.pricePerBox ?? 0),
    unitPrice: priceText(p?.pricePerUnit ?? 0),
    unitManual: !!p?.pricePerUnit,
    weight: weightText(p?.boxWeight ?? 0),
    weightUnit: p?.boxWeightUnit ?? 'lb',
    ...sizeModel(p),
    active: p?.active ?? true,
    allergens: [...(p?.allergens ?? [])],
    cost: priceText(cost),
  };
}

/** An automatic price per unit is stored as 0, so it keeps following the price and the pack. */
function toData({
  price,
  unitPrice,
  unitManual,
  weight,
  weightUnit,
  size,
  sizeUnit,
  ...rest
}: Omit<ProductModel, 'cost'>): ProductData {
  const pricePerUnit = unitManual ? (parsePrice(unitPrice) ?? 0) : 0;
  const amount = sizeUnit && sizeUnit !== 'text' ? parseSizeValue(size) : null;
  const sized =
    amount !== null && sizeUnit && sizeUnit !== 'text'
      ? { size: sizeText(amount, sizeUnit), sizeValue: amount, sizeUnit }
      : { size, sizeValue: 0, sizeUnit: size.trim() ? ('text' as const) : ('' as const) };
  return {
    ...rest,
    ...sized,
    pricePerBox: parsePrice(price) ?? 0,
    pricePerUnit,
    boxWeight: parseWeight(weight) ?? 0,
    boxWeightUnit: weightUnit,
  };
}

interface DuplicateWarning {
  /** Ref and UPC that were checked; the warning holds only while they stay the same. */
  readonly key: string;
  readonly ref: Product | null;
  readonly upc: Product | null;
}

function keepExtras(): Record<ExtraPhoto, PhotoChange> {
  return { back: { kind: 'keep' }, case: { kind: 'keep' } };
}

/** Value of the category list that switches to typing a new one. */
const NEW_CATEGORY = '\u0000new';

const duplicateKey = (m: Pick<ProductModel, 'ref' | 'upc'>) =>
  `${m.ref.trim().toLowerCase()}|${normalizeUpc(m.upc)}`;

/** Create (`/products/new`) or edit (`/products/:id`) a product and its photo. */
@Component({
  selector: 'app-product-form',
  imports: [
    FormField,
    FormRoot,
    RouterLink,
    LucideArrowLeft,
    LucideCheck,
    LucideChevronDown,
    LucideChevronLeft,
    LucideChevronRight,
    LucideDollarSign,
    LucideGlobe,
    LucideImagePlus,
    LucideLoaderCircle,
    LucideLock,
    LucideTriangleAlert,
    LucideNotebookPen,
    LucidePackage,
    LucideScanBarcode,
    LucideTrash2,
    LucideTruck,
    LucideUpload,
    LucideX,
    LucideZoomIn,
    FormAlert,
    TextField,
    SaveShortcut,
  ],
  templateUrl: './product-form.html',
  host: { '(document:keydown)': 'onKey($event)' },
})
export class ProductForm {
  private readonly products = inject(ProductsService);
  private readonly costs = inject(ProductCostsService);
  private readonly notices = inject(NoticeService);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  protected readonly t = inject(I18nService).t;
  protected readonly isAdmin = inject(AuthService).isAdmin;

  /** Route parameter; absent on `/products/new`. */
  readonly id = input<string>();
  /** The product list's search, filters and page size, carried in the URL from the list. */
  readonly q = input<string>();
  readonly status = input<string>();
  readonly missing = input<string>();
  readonly category = input<string>();
  readonly size = input<string>();

  private readonly existing = resource({
    params: () => this.id(),
    loader: ({ params }) => this.products.get(params),
  });

  /** The private cost (0 when none, or when the person is not an administrator). */
  private readonly existingCost = resource({
    params: () => this.id(),
    loader: ({ params }) => this.costs.get(params),
  });

  protected readonly editing = computed(() => !!this.id());
  /** The Ref. is required, except when editing an older product saved without one. */
  protected readonly refRequired = computed(
    () => !this.editing() || !!this.existing.value()?.ref.trim(),
  );
  /** Apple keyboards save with ⌘ S instead of Ctrl S. */
  protected readonly isMac = /Mac|iPhone|iPad/.test(
    inject(DOCUMENT).defaultView?.navigator.platform ?? '',
  );
  protected readonly loading = computed(
    () => this.editing() && (this.existing.isLoading() || this.existingCost.isLoading()),
  );
  protected readonly notFound = computed(
    () => this.editing() && !this.existing.isLoading() && this.existing.value() === null,
  );
  protected readonly loadError = computed(() =>
    this.existing.error() ? errorKey(this.existing.error()) : null,
  );
  protected readonly savedName = computed(() => this.existing.value()?.description ?? '');
  /** A message from the product saved just before (Save and continue). */
  protected readonly notice = signal(inject(NoticeService).take());

  private readonly model = linkedSignal<ProductModel>(() =>
    toModel(this.existing.value(), this.existingCost.value() ?? 0),
  );

  // Category: picked from the list (approved ones and those other products use) or typed new.
  private readonly allProducts = this.products.watchAll().products;
  /** Private costs (administrators only), so Previous / Next follow a "Sin costo" list too. */
  private readonly allCosts = this.costs.watchAll();
  protected readonly newCategoryValue = NEW_CATEGORY;
  protected readonly categoryOptions = computed(() => {
    const current = this.model().category;
    const names = categoryNames(this.allProducts() ?? []);
    const clean = current.trim();
    return clean && clean !== NEW_CATEGORY && !names.includes(canonicalCategory(clean, names))
      ? [...names, clean]
      : names;
  });
  protected readonly typingCategory = signal(false);
  private readonly categoryInput = viewChild('categoryField', { read: ElementRef });

  protected chooseCategory(value: string): void {
    this.productForm.category().markAsDirty();
    this.model.update((m) => ({ ...m, category: value === NEW_CATEGORY ? '' : value }));
    if (value !== NEW_CATEGORY) return;
    this.typingCategory.set(true);
    afterNextRender(
      () =>
        (this.categoryInput()?.nativeElement as HTMLElement | undefined)
          ?.querySelector('input')
          ?.focus(),
      { injector: this.injector },
    );
  }

  protected backToCategoryList(): void {
    this.model.update((m) => ({ ...m, category: '' }));
    this.typingCategory.set(false);
  }

  // The photo: kept, replaced by a prepared file, or removed. Saved together with the form.
  protected readonly photo = signal<PhotoChange>({ kind: 'keep' });
  protected readonly photoBusy = signal(false);
  protected readonly photoError = signal<PhotoError['code'] | null>(null);
  protected readonly dragging = signal(false);
  private readonly newPhotoUrl = signal<string | null>(null);
  protected readonly preview = computed(() => {
    const change = this.photo();
    if (change.kind === 'replace') return this.newPhotoUrl();
    if (change.kind === 'remove') return null;
    return this.existing.value()?.photoUrl || null;
  });

  constructor() {
    inject(UnsavedChanges).watch(() => this.dirty());
    rememberOpenRecord(() => {
      const p = this.existing.value();
      return p && { title: p.description, detail: p.ref };
    });
    inject(DestroyRef).onDestroy(() => {
      this.setNewPhotoUrl(null);
      for (const which of EXTRA_PHOTOS) this.setExtraUrl(which, null);
    });
    // An automatic price per unit shows the calculation and follows price and pack.
    effect(() => {
      const auto = this.unitAuto();
      if (this.model().unitManual) return;
      const text = auto ? priceText(auto.value) : '';
      if (untracked(this.model).unitPrice !== text) {
        this.model.update((m) => ({ ...m, unitPrice: text }));
      }
    });
  }

  protected async pickPhoto(file: File | undefined): Promise<void> {
    if (!file) return;
    this.photoError.set(null);
    this.photoBusy.set(true);
    try {
      const blob = await preparePhoto(file);
      this.setNewPhotoUrl(URL.createObjectURL(blob));
      this.photo.set({ kind: 'replace', file: blob });
    } catch (e) {
      this.photoError.set(e instanceof PhotoError ? e.code : 'notImage');
    } finally {
      this.photoBusy.set(false);
    }
  }

  protected onFileInput(event: Event): void {
    const el = event.target as HTMLInputElement;
    void this.pickPhoto(el.files?.[0]);
    el.value = '';
  }

  protected onDragOver(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    this.dragging.set(true);
  }

  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    void this.pickPhoto(event.dataTransfer?.files[0]);
  }

  protected removePhoto(): void {
    this.photoError.set(null);
    this.setNewPhotoUrl(null);
    this.photo.set(this.existing.value()?.photoPath ? { kind: 'remove' } : { kind: 'keep' });
  }

  private setNewPhotoUrl(url: string | null): void {
    const old = this.newPhotoUrl();
    if (old) URL.revokeObjectURL(old);
    this.newPhotoUrl.set(url);
  }

  // The two extra photos (back of the pack, case): only the website shows them.
  protected readonly extraPhotos = EXTRA_PHOTOS;
  protected readonly extras = signal<Record<ExtraPhoto, PhotoChange>>(keepExtras());
  protected readonly extraBusy = signal<ExtraPhoto | null>(null);
  protected readonly extraError = signal<PhotoError['code'] | null>(null);
  private readonly extraUrls = signal<Partial<Record<ExtraPhoto, string>>>({});
  protected readonly extraPreview = computed(() => {
    const changes = this.extras();
    const urls = this.extraUrls();
    const p = this.existing.value();
    const result: Partial<Record<ExtraPhoto, string>> = {};
    for (const which of EXTRA_PHOTOS) {
      const change = changes[which];
      const src =
        change.kind === 'replace'
          ? urls[which]
          : change.kind === 'remove'
            ? ''
            : p?.[EXTRA_PHOTO_FIELDS[which].url];
      if (src) result[which] = src;
    }
    return result;
  });

  protected async pickExtra(which: ExtraPhoto, event: Event): Promise<void> {
    const el = event.target as HTMLInputElement;
    const file = el.files?.[0];
    el.value = '';
    if (!file) return;
    this.extraError.set(null);
    this.extraBusy.set(which);
    try {
      const blob = await preparePhoto(file);
      this.setExtraUrl(which, URL.createObjectURL(blob));
      this.extras.update((e) => ({ ...e, [which]: { kind: 'replace', file: blob } }));
    } catch (e) {
      this.extraError.set(e instanceof PhotoError ? e.code : 'notImage');
    } finally {
      this.extraBusy.set(null);
    }
  }

  protected removeExtra(which: ExtraPhoto): void {
    this.extraError.set(null);
    this.setExtraUrl(which, null);
    const saved = this.existing.value()?.[EXTRA_PHOTO_FIELDS[which].path];
    this.extras.update((e) => ({ ...e, [which]: saved ? { kind: 'remove' } : { kind: 'keep' } }));
  }

  private setExtraUrl(which: ExtraPhoto, url: string | null): void {
    const old = this.extraUrls()[which];
    if (old) URL.revokeObjectURL(old);
    this.extraUrls.update((u) => ({ ...u, [which]: url ?? undefined }));
  }

  private extraChanges(): ExtraPhotoChanges {
    return this.extras();
  }

  // "Página web": closed by default so the form stays short; one line says what is missing.
  protected readonly webOpen = signal(false);
  protected readonly allergenCodes = ALLERGENS;
  protected readonly webMax = PRODUCT_MAX_LENGTH.webDescriptionEs;
  protected readonly webLangs = [
    { field: 'webDescriptionEs', badge: 'ES' },
    { field: 'webDescriptionEn', badge: 'EN' },
  ] as const;
  protected readonly webSummary = computed(() => {
    const m = this.model();
    return [
      { key: 'description', done: !!m.webDescriptionEs.trim() && !!m.webDescriptionEn.trim() },
      { key: 'ingredients', done: !!m.ingredients.trim() },
      { key: 'allergens', done: m.allergens.length > 0 },
    ] as const;
  });

  protected hasAllergen(code: Allergen): boolean {
    return this.model().allergens.includes(code);
  }

  protected toggleAllergen(code: Allergen): void {
    this.productForm.allergens().markAsDirty();
    this.model.update((m) => ({
      ...m,
      allergens: m.allergens.includes(code)
        ? m.allergens.filter((a) => a !== code)
        : ALLERGENS.filter((a) => a === code || m.allergens.includes(a)),
    }));
  }

  /** Price per box ÷ units per box, offered while the price per unit is something else. */
  // Price per unit: price per box ÷ pack while the person has not typed one.
  protected readonly unitAuto = computed(() => {
    const m = this.model();
    const value = unitPriceFromBox(parsePrice(m.price) ?? 0, m.pack);
    return value === null ? null : { value, text: formatMoney(value), units: m.pack.trim() };
  });
  protected readonly unitManual = computed(() => this.model().unitManual);

  /**
   * What is lost per box when the cost is above the price per box. Only a warning: selling at a
   * loss on purpose is allowed, so it never blocks saving.
   */
  protected readonly costLoss = computed(() => {
    const m = this.model();
    const cost = parsePrice(m.cost) ?? 0;
    const price = parsePrice(m.price) ?? 0;
    return cost > 0 && price > 0 && cost > price ? formatMoney(cost - price) : null;
  });

  /** Typing in the field makes the price per unit manual. */
  protected unitTyped(): void {
    if (!this.model().unitManual) this.model.update((m) => ({ ...m, unitManual: true }));
  }

  protected unitBackToAuto(): void {
    this.model.update((m) => ({ ...m, unitManual: false }));
  }

  // Size: a number and its unit, shown in the other units; or a measure kept as text.
  protected readonly sizeKinds = SIZE_KINDS;
  protected readonly sizeHint = computed(() => {
    const { size, sizeUnit } = this.model();
    const t = this.t().products.form;
    if (sizeUnit === 'text' || !sizeUnit) {
      const before = this.existing.value();
      const read = before && !before.sizeUnit ? readSize(before.size) : null;
      return read?.kind === 'review' && before?.size.trim() ? t.sizeReview : t.sizeTextHint;
    }
    const value = parseSizeValue(size);
    return value ? '= ' + sizeConversions(value, sizeUnit) : t.sizeHint;
  });
  /** With plain oz, the millilitres it would be if the product is a liquid (approximate). */
  protected readonly sizeLiquid = computed(() => {
    const { size, sizeUnit } = this.model();
    if (sizeUnit !== 'oz') return null;
    const value = parseSizeValue(size);
    const ml = value ? ozAsMillilitres(value, sizeUnit) : null;
    return ml ? this.t().products.form.sizeIfLiquid(ml) : null;
  });

  // Box weight: typed in one unit, shown in the others with exact factors.
  protected readonly weightUnits = WEIGHT_UNITS;
  protected readonly weightConversions = computed(() => {
    const { weight, weightUnit } = this.model();
    const value = parseWeight(weight);
    if (!value) return null;
    const all = convertWeight(value, weightUnit);
    return WEIGHT_UNITS.filter((u) => u !== weightUnit)
      .map((u) => `${formatWeight(all[u])} ${u}`)
      .join(' · ');
  });

  /** The notes say the UPC is still to be confirmed and a UPC is typed. */
  protected readonly upcPending = computed(() => {
    const m = this.model();
    return !!m.upc.trim() && upcPendingInNotes(m.notes);
  });

  protected readonly error = signal<ErrorKey | null>(null);
  private readonly checked = signal<DuplicateWarning | null>(null);
  /** Products that already use this ref or UPC, once the person has been warned. */
  protected readonly duplicate = computed(() => {
    const warning = this.checked();
    return warning && warning.key === duplicateKey(this.model()) ? warning : null;
  });

  protected readonly productForm = form(
    this.model,
    (path) => {
      required(path.description);
      // The reference is the supplier's, typed by hand. Old products saved without one can still
      // be edited without it.
      required(path.ref, { when: () => this.refRequired() });
      for (const f of PRODUCT_TEXT_FIELDS) maxLength(path[f], PRODUCT_MAX_LENGTH[f]);
      validate(path.size, ({ value, valueOf }) => {
        const unit = valueOf(path.sizeUnit);
        if (!value().trim() || !unit || unit === 'text') return null;
        return parseSizeValue(value()) === null ? { kind: 'sizeNumber' } : null;
      });
      validate(path.price, ({ value }) =>
        parsePrice(value()) === null ? { kind: 'price' } : null,
      );
      validate(path.unitPrice, ({ value }) =>
        parsePrice(value()) === null ? { kind: 'price' } : null,
      );
      validate(path.cost, ({ value }) => (parsePrice(value()) === null ? { kind: 'price' } : null));
      validate(path.weight, ({ value }) =>
        parseWeight(value()) === null ? { kind: 'weight' } : null,
      );
    },
    {
      submission: {
        action: async (f) => {
          this.error.set(null);
          const model = f().value();
          // The cost never goes into the product, which every user can read.
          const { cost, ...product } = model;
          const typed = toData(product);
          const data = {
            ...typed,
            // Saving with the UPC filled in is the confirmation.
            notes: typed.upc.trim() ? withoutUpcPending(typed.notes) : typed.notes,
            category: canonicalCategory(typed.category, categoryNames(this.allProducts() ?? [])),
          };
          const id = this.id();
          const name = data.description.trim();
          try {
            // A reference is never repeated. A repeated UPC only needs a second click.
            const found = await this.products.duplicates(data, id);
            if (found.ref && !id) {
              this.checked.set(null);
              this.openCompare(found.ref, data);
              return;
            }
            if (found.ref || (found.upc && !this.duplicate()?.upc)) {
              this.checked.set({ key: duplicateKey(model), ...found });
              return;
            }
            const saved = await this.products.save(
              id,
              data,
              this.photo(),
              this.existing.value() ?? undefined,
              this.extraChanges(),
            );
            await this.saveCost(saved, cost);
          } catch (e) {
            this.error.set(errorKey(e));
            return;
          }
          this.notices.show({
            tone: 'success',
            text: () => (id ? this.t().products.updated(name) : this.t().products.created(name)),
          });
          const then = this.saveThen();
          await (then ? this.openProduct(then) : this.backToList());
        },
      },
    },
  );

  // Previous / Next: the neighbours in the product list as it was filtered and sorted.
  private readonly listFilter = computed(() =>
    readListFilter({
      q: this.q(),
      status: this.status(),
      missing: this.missing(),
      category: this.category(),
    }),
  );
  protected readonly neighbours = computed(() => {
    const id = this.id();
    const all = this.allProducts();
    if (!id || !all) return null;
    const list = filterProducts(all, this.listFilter(), this.allCosts()).map((r) => r.product);
    const index = list.findIndex((p) => p.id === id);
    if (index < 0) return null;
    return {
      index,
      total: list.length,
      previous: list[index - 1] ?? null,
      next: list[index + 1] ?? null,
    };
  });
  /** Where "Back to products" goes: the same filters, on the page that holds this product. */
  private readonly listParams = computed(() => {
    const size = pageSizeOf(this.size());
    const index = this.neighbours()?.index ?? 0;
    return listQueryParams(this.listFilter(), Math.floor(index / size) + 1, size);
  });
  protected readonly backParams = this.listParams;
  /** Same filters on the next product's form; the page is worked out again there. */
  private readonly formParams = computed(() => ({ ...this.listParams(), page: null }));

  private readonly unsavedDialog = viewChild<ElementRef<HTMLDialogElement>>('unsavedDialog');
  /** The product to open once the person answers the unsaved-changes question. */
  protected readonly pendingMove = signal<Product | null>(null);
  /** Set by "Save and continue": the product to open after saving. */
  private readonly saveThen = signal<Product | null>(null);
  protected readonly dirty = computed(
    () =>
      this.productForm().dirty() ||
      this.photo().kind !== 'keep' ||
      EXTRA_PHOTOS.some((w) => this.extras()[w].kind !== 'keep'),
  );

  protected step(direction: -1 | 1): void {
    const n = this.neighbours();
    const target = direction === -1 ? n?.previous : n?.next;
    if (!target || this.productForm().submitting()) return;
    if (!this.dirty()) {
      void this.openProduct(target);
      return;
    }
    this.pendingMove.set(target);
    this.unsavedDialog()?.nativeElement.showModal();
  }

  protected keepEditing(): void {
    this.unsavedDialog()?.nativeElement.close();
  }

  protected discardAndGo(): void {
    const target = this.pendingMove();
    this.unsavedDialog()?.nativeElement.close();
    if (!target) return;
    this.discard();
    void this.openProduct(target);
  }

  protected async saveAndGo(): Promise<void> {
    const target = this.pendingMove();
    this.unsavedDialog()?.nativeElement.close();
    if (!target) return;
    this.saveThen.set(target);
    try {
      await submit(this.productForm);
    } finally {
      // If the form had errors or a warning, the person stays here and sees them.
      this.saveThen.set(null);
    }
  }

  /**
   * Ctrl S (⌘ S on a Mac) saves from anywhere in the form. ← → move between products when the
   * focus is not in a field and no dialog is open.
   */
  protected onKey(event: KeyboardEvent): void {
    if (
      event.key.toLowerCase() === 's' &&
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      !event.shiftKey
    ) {
      event.preventDefault();
      if (document.querySelector('dialog[open]') || this.productForm().submitting()) return;
      if (this.photoBusy() || this.extraBusy()) return;
      void submit(this.productForm);
      return;
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented)
      return;
    const target = event.target instanceof Element ? event.target : null;
    if (
      target?.closest('input, select, textarea, [contenteditable], dialog') ||
      document.querySelector('dialog[open]')
    )
      return;
    if (!this.neighbours()) return;
    event.preventDefault();
    this.step(event.key === 'ArrowLeft' ? -1 : 1);
  }

  private openProduct(p: Product): Promise<boolean> {
    return this.router.navigate(['/products', p.id], { queryParams: this.formParams() });
  }

  private backToList(): Promise<boolean> {
    return this.router.navigate(['/products'], { queryParams: this.listParams() });
  }

  // A new product whose reference already exists: both side by side, and the person decides.
  private readonly compareDialog = viewChild<ElementRef<HTMLDialogElement>>('compareDialog');
  private readonly refField = viewChild('refField', { read: ElementRef });
  protected readonly conflict = signal<{ existing: Product; incoming: ProductData } | null>(null);
  protected readonly resolving = signal(false);
  protected readonly compareError = signal<ErrorKey | null>(null);
  protected readonly compareRows = computed(() => {
    const c = this.conflict();
    return c ? compareRows(c.existing, c.incoming, this.t()) : [];
  });

  private openCompare(existing: Product, incoming: ProductData): void {
    this.compareError.set(null);
    this.conflict.set({ existing, incoming });
    this.compareDialog()?.nativeElement.showModal();
  }

  protected closeCompare(): void {
    this.compareDialog()?.nativeElement.close();
  }

  /** Back to the form to type another reference. */
  protected changeRef(): void {
    this.closeCompare();
    const input = (this.refField()?.nativeElement as HTMLElement | undefined)?.querySelector(
      'input',
    );
    input?.focus();
    input?.select();
  }

  /** The new entry is dropped; the product already saved stays as it is. */
  protected async keepExisting(): Promise<void> {
    const c = this.conflict();
    if (!c) return;
    this.closeCompare();
    this.discard();
    const name = c.existing.description;
    this.notices.show({ tone: 'success', text: () => this.t().products.form.keptExisting(name) });
    await this.backToList();
  }

  /**
   * The saved product takes the new values under its own id, so estimates that use it stay
   * linked. Empty fields keep the old values, and the old photo stays unless a new one was chosen.
   */
  protected async replaceExisting(): Promise<void> {
    const c = this.conflict();
    if (!c) return;
    this.resolving.set(true);
    this.compareError.set(null);
    try {
      await this.products.save(
        c.existing.id,
        replaceProduct(c.existing, c.incoming),
        this.photo(),
        c.existing,
        this.extraChanges(),
      );
      // An empty cost in the new entry keeps the saved one, like the other fields.
      if (parsePrice(this.model().cost)) await this.saveCost(c.existing.id, this.model().cost);
    } catch (e) {
      this.compareError.set(errorKey(e));
      return;
    } finally {
      this.resolving.set(false);
    }
    this.closeCompare();
    this.discard();
    const name = c.incoming.description.trim() || c.existing.description;
    this.notices.show({ tone: 'success', text: () => this.t().products.form.replaced(name) });
    await this.backToList();
  }

  /** Writes the private cost of a product when an administrator changed it. */
  private async saveCost(productId: string, typed: string): Promise<void> {
    if (!this.isAdmin()) return;
    const cost = parsePrice(typed) ?? 0;
    const before = productId === this.id() ? (this.existingCost.value() ?? 0) : null;
    if (cost !== before) await this.costs.set(productId, cost);
  }

  /** Nothing left to save: leaving the page must not ask about unsaved changes. */
  private discard(): void {
    this.productForm().reset();
    this.setNewPhotoUrl(null);
    this.photo.set({ kind: 'keep' });
    for (const which of EXTRA_PHOTOS) this.setExtraUrl(which, null);
    this.extras.set(keepExtras());
  }

  // The photo, shown large in a dialog. Esc, the X or a click outside the photo closes it.
  private readonly zoomDialog = viewChild<ElementRef<HTMLDialogElement>>('zoomDialog');

  protected openZoom(): void {
    this.zoomDialog()?.nativeElement.showModal();
  }

  protected closeZoom(): void {
    this.zoomDialog()?.nativeElement.close();
  }

  /** A click on the dialog itself (not its content) is a click on the dark backdrop. */
  protected onZoomClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.closeZoom();
  }

  // Deleting, behind a confirmation dialog (administrators only).
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('deleteDialog');
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal<ErrorKey | null>(null);

  protected askDelete(): void {
    this.deleteError.set(null);
    this.dialog()?.nativeElement.showModal();
  }

  protected closeDelete(): void {
    this.dialog()?.nativeElement.close();
  }

  protected async confirmDelete(): Promise<void> {
    const product = this.existing.value();
    if (!product) return;
    this.deleting.set(true);
    this.deleteError.set(null);
    try {
      await this.products.remove(product);
      if (this.existingCost.value()) await this.costs.set(product.id, 0);
    } catch (e) {
      this.deleteError.set(errorKey(e));
      return;
    } finally {
      this.deleting.set(false);
    }
    this.closeDelete();
    const name = product.description;
    this.notices.show({ tone: 'success', text: () => this.t().products.deleted(name) });
    await this.backToList();
  }
}

export interface CompareRow {
  readonly label: string;
  readonly existing: string;
  readonly incoming: string;
  /** The new entry left it empty, so the saved value stays if it replaces the product. */
  readonly kept: boolean;
  readonly changes: boolean;
}

/** One row per field, as the product reads now and as the new entry has it. */
function compareRows(existing: Product, incoming: ProductData, t: Messages): CompareRow[] {
  const f = t.products.form;
  const money = (n: number) => (n > 0 ? formatMoney(n) : '');
  const result = replaceProduct(existing, incoming);
  const row = (label: string, before: string, typed: string, after: string): CompareRow => {
    const kept = !typed.trim() && !!before.trim();
    return {
      label,
      existing: before,
      incoming: typed,
      kept,
      changes: after.trim() !== before.trim(),
    };
  };
  const text = (
    label: string,
    key:
      | 'ref'
      | 'code'
      | 'description'
      | 'upc'
      | 'size'
      | 'pack'
      | 'qtyPerPallet'
      | 'notes'
      | 'category',
  ) => row(label, existing[key], incoming[key], result[key]);
  const status = (active: boolean) => (active ? f.compareActive : f.compareInactive);
  return [
    text(f.ref, 'ref'),
    text(f.code, 'code'),
    text(f.description, 'description'),
    text(f.upc, 'upc'),
    text(f.size, 'size'),
    text(f.pack, 'pack'),
    row(
      f.price,
      money(existing.pricePerBox),
      money(incoming.pricePerBox),
      money(result.pricePerBox),
    ),
    row(
      f.unitPrice,
      money(unitPrice(existing)),
      money(unitPrice(incoming)),
      money(unitPrice(result)),
    ),
    text(f.pallet, 'qtyPerPallet'),
    text(f.category, 'category'),
    text(f.notes, 'notes'),
    row(f.active, status(existing.active), status(incoming.active), status(result.active)),
  ];
}

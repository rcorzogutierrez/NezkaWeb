import {
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { FormField, FormRoot, form, maxLength, required, validate } from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';
import {
  LucideArrowLeft,
  LucideCarrot,
  LucideDollarSign,
  LucideLoaderCircle,
  LucideTrash2,
} from '@lucide/angular';
import { SaveShortcut, SaveShortcutDirective } from '../../shared/ui/save-shortcut';
import { type ErrorKey, errorKey } from '../../core/auth/auth-errors';
import { AuthService } from '../../core/auth/auth.service';
import { I18nService } from '../../core/i18n/i18n.service';
import {
  PRODUCE_CATEGORIES,
  PRODUCE_MAX,
  type Produce,
  type ProduceCategory,
  type ProduceData,
  brandsInUse,
  listNote,
  sameBrand,
  palletBaseOf,
  parseBase,
  produceName,
} from '../../core/produce/produce';
import { BrandNotesInput } from '../../shared/produce/brand-notes-input';
import { BrandsInput } from '../../shared/produce/brands-input';
import { ITEM_BASE, PalletBasesInput } from '../../shared/produce/pallet-bases-input';
import { ProduceService } from '../../core/produce/produce.service';
import { rememberOpenRecord } from '../../core/usage/usage.service';
import { parsePrice, priceText } from '../../core/products/product';
import { UnsavedChanges } from '../../core/session/unsaved-changes.service';
import { FormAlert } from '../../shared/ui/form-alert';
import { NoticeService } from '../../shared/ui/notice.service';
import { TextField } from '../../shared/ui/text-field';
import { ProducePhotosField } from './produce-photos-field';

/** What the form edits: like ProduceData, but the price is the text typed. */
interface ProduceModel {
  code: string;
  name: string;
  note: string;
  brands: string[];
  /** Note on the list as typed, by brand (with brands, instead of `note`). */
  brandNotes: Record<string, string>;
  /** Pallet base as typed, by brand (or `ITEM_BASE` for the item). */
  bases: Record<string, string>;
  internalNote: string;
  unit: string;
  category: ProduceCategory;
  price: string;
  active: boolean;
}

function toModel(p?: Produce | null): ProduceModel {
  return {
    code: p?.code ?? '',
    name: p?.name ?? '',
    note: p?.note ?? '',
    brands: [...(p?.brands ?? [])],
    brandNotes: notesText(p),
    bases: basesText(p),
    internalNote: p?.internalNote ?? '',
    unit: p?.unit ?? '',
    category: p?.category ?? 'fruits',
    price: priceText(p?.price ?? 0),
    active: p?.active ?? true,
  };
}

/** Each brand's note; an item that only had one note starts with it on every brand. */
function notesText(p?: Produce | null): Record<string, string> {
  const out: Record<string, string> = {};
  const own = Object.entries(p?.brandNotes ?? {});
  for (const b of p?.brands ?? []) {
    const found = own.find(([k]) => sameBrand(k, b));
    const note = found ? found[1] : own.length ? '' : (p?.note ?? '');
    if (note) out[b] = note;
  }
  return out;
}

function basesText(p?: Produce | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (p?.palletBase) out[ITEM_BASE] = String(p.palletBase);
  for (const b of p?.brands ?? []) {
    const n = palletBaseOf(p!, b);
    if (n) out[b] = String(n);
  }
  return out;
}

function toData({ price, bases, brandNotes: typed, ...rest }: ProduceModel): ProduceData {
  const value = parsePrice(price) ?? 0;
  const base = (key: string) => {
    const n = parseBase(bases[key] ?? '');
    return n === null || Number.isNaN(n) ? null : n;
  };
  const brandBases: Record<string, number> = {};
  for (const b of rest.brands) {
    const n = base(b);
    if (n !== null) brandBases[b] = n;
  }
  const brandNotes: Record<string, string> = {};
  for (const b of rest.brands) {
    const note = (typed[b] ?? '').replace(/\s+/g, ' ').trim();
    if (note) brandNotes[b] = note;
  }
  return {
    ...rest,
    // With brands, the item's own note is the brands' notes together (kept if the brands go).
    note: rest.brands.length
      ? listNote({ brands: rest.brands, brandNotes }).slice(0, PRODUCE_MAX.note)
      : rest.note,
    brandNotes,
    palletBase: rest.brands.length ? null : base(ITEM_BASE),
    brandBases,
    price: value > 0 ? value : null,
  };
}

/** Create (`/produce/new`) or edit (`/produce/:id`) one fresh item. */
@Component({
  selector: 'app-produce-form',
  imports: [
    FormField,
    FormRoot,
    RouterLink,
    LucideArrowLeft,
    LucideCarrot,
    LucideDollarSign,
    LucideLoaderCircle,
    LucideTrash2,
    FormAlert,
    TextField,
    ProducePhotosField,
    BrandsInput,
    BrandNotesInput,
    PalletBasesInput,
    SaveShortcut,
    SaveShortcutDirective,
  ],
  templateUrl: './produce-form.html',
})
export class ProduceForm {
  private readonly produce = inject(ProduceService);
  private readonly notices = inject(NoticeService);
  private readonly router = inject(Router);
  protected readonly t = inject(I18nService).t;
  protected readonly isAdmin = inject(AuthService).isAdmin;
  protected readonly categories = PRODUCE_CATEGORIES;

  /** Route parameter; absent on `/produce/new`. */
  readonly id = input<string>();
  /** `?focus=unit`: opened from "+ Agregar" on the Prices page, the cursor goes to Presentación. */
  readonly focus = input<string>();
  /** `?from=inventory`: opened from the Inventory panel, so saving or leaving goes back there. */
  readonly from = input<string>();
  protected readonly backUrl = computed(() =>
    this.from() === 'inventory' ? '/inventory' : '/produce',
  );

  private readonly existing = resource({
    params: () => this.id(),
    loader: ({ params }) => this.produce.get(params),
  });

  protected readonly editing = computed(() => !!this.id());
  protected readonly loading = computed(() => this.editing() && this.existing.isLoading());
  protected readonly notFound = computed(
    () => this.editing() && !this.existing.isLoading() && this.existing.value() === null,
  );
  protected readonly loadError = computed(() =>
    this.existing.error() ? errorKey(this.existing.error()) : null,
  );
  /** The item as it is now for everyone, so photos added here or by others show at once. */
  private readonly live = this.produce.watchAll().items;
  protected readonly liveItem = computed(() => {
    const id = this.id();
    return (id && this.live()?.find((p) => p.id === id)) || this.existing.value() || null;
  });
  protected readonly savedName = computed(() => {
    const p = this.existing.value();
    return p ? [produceName(p), p.unit].filter(Boolean).join(' · ') : '';
  });
  /** How the list will show the item with the notes typed per brand. */
  protected readonly notesPreview = computed(() => {
    const { name, brands, brandNotes } = this.model();
    const note = listNote({ brands, brandNotes });
    return note && name.trim() ? produceName({ name: name.trim(), note }) : '';
  });
  /** Brands in use on every item, suggested while typing one. */
  protected readonly knownBrands = computed(() => brandsInUse(this.live() ?? []));

  private readonly model = linkedSignal<ProduceModel>(() => toModel(this.existing.value()));
  protected readonly error = signal<ErrorKey | null>(null);

  protected readonly produceForm = form(
    this.model,
    (path) => {
      maxLength(path.code, PRODUCE_MAX.code);
      required(path.name);
      maxLength(path.name, PRODUCE_MAX.name);
      maxLength(path.unit, PRODUCE_MAX.unit);
      maxLength(path.note, PRODUCE_MAX.note);
      maxLength(path.internalNote, PRODUCE_MAX.internalNote);
      validate(path.bases, ({ value, valueOf }) => {
        const brands = valueOf(path.brands);
        const keys = brands.length ? brands : [ITEM_BASE];
        return keys.some((k) => Number.isNaN(parseBase(value()[k] ?? '')))
          ? { kind: 'palletBase' }
          : null;
      });
      validate(path.price, ({ value }) =>
        parsePrice(value()) === null ? { kind: 'price' } : null,
      );
    },
    {
      submission: {
        action: async (f) => {
          this.error.set(null);
          const data = toData(f().value());
          const id = this.id();
          const name = produceName(data);
          try {
            await this.produce.save(id, data, this.existing.value() ?? undefined);
          } catch (e) {
            this.error.set(errorKey(e));
            return;
          }
          this.notices.show({
            tone: 'success',
            text: () =>
              id ? this.t().produce.form.updated(name) : this.t().produce.form.created(name),
          });
          await this.router.navigateByUrl(this.backUrl());
        },
      },
    },
  );

  private readonly unitField = viewChild('unitField', { read: ElementRef });

  constructor() {
    inject(UnsavedChanges).watch(() => this.produceForm().dirty());
    rememberOpenRecord(() => {
      const p = this.existing.value();
      return p && { title: produceName(p), detail: p.unit };
    });
    let focused = false;
    effect(() => {
      const host = this.unitField()?.nativeElement as HTMLElement | undefined;
      if (focused || this.focus() !== 'unit' || !host || this.loading()) return;
      focused = true;
      host.querySelector('input')?.focus();
    });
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
    const item = this.existing.value();
    if (!item) return;
    this.deleting.set(true);
    this.deleteError.set(null);
    try {
      await this.produce.remove(item.id);
    } catch (e) {
      this.deleteError.set(errorKey(e));
      return;
    } finally {
      this.deleting.set(false);
    }
    this.closeDelete();
    this.produceForm().reset();
    const name = this.savedName();
    this.notices.show({ tone: 'success', text: () => this.t().produce.form.deleted(name) });
    await this.router.navigateByUrl(this.backUrl());
  }
}

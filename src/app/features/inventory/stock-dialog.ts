import {
  Component,
  type ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  LucideArrowLeft,
  LucideLoaderCircle,
  LucidePackagePlus,
  LucidePencil,
  LucideX,
} from '@lucide/angular';
import { type ErrorKey, errorKey } from '../../core/auth/auth-errors';
import { produceName } from '../../core/produce/produce';
import { I18nService } from '../../core/i18n/i18n.service';
import {
  ADJUST_KINDS,
  type AdjustKind,
  type Move,
  type StockRow,
  parseQty,
  qtyText,
  roundQty,
} from '../../core/inventory/inventory';
import { InventoryService } from '../../core/inventory/inventory.service';
import { FormAlert } from '../../shared/ui/form-alert';
import { signedQty, whenText } from './inventory-text';
import { QtyStepper } from './qty-stepper';
import { MoveKindBadge, StockLevelBadge } from './stock-badges';
import { ProduceNamePipe } from '../../shared/produce/produce-name.pipe';

/**
 * One item's stock: its alert level, a quick adjustment (spoiled, gift, other) and its last
 * movements. A panel at the side on wide screens, the whole screen on phones.
 */
@Component({
  selector: 'app-stock-dialog',
  imports: [
    ProduceNamePipe,
    RouterLink,
    LucideArrowLeft,
    LucidePencil,
    LucideLoaderCircle,
    LucidePackagePlus,
    LucideX,
    FormAlert,
    QtyStepper,
    StockLevelBadge,
    MoveKindBadge,
  ],
  templateUrl: './stock-dialog.html',
})
export class StockDialog {
  private readonly inventory = inject(InventoryService);
  private readonly i18n = inject(I18nService);
  protected readonly t = this.i18n.t;

  readonly row = input.required<StockRow>();
  readonly closed = output<void>();
  /** A confirmation for the page, after something was saved. */
  readonly saved = output<() => string>();

  protected readonly kinds = ADJUST_KINDS;

  protected readonly moves = resource({
    params: () => ({ id: this.row().item.id, qty: this.row().stock?.qty }),
    loader: ({ params }) => this.inventory.movesOf(params.id),
  });
  protected readonly recent = computed(() => (this.moves.value() ?? []).slice(0, 8));

  protected readonly qty = computed(() => this.row().stock?.qty ?? 0);

  // Alert level
  protected readonly minText = linkedSignal(() => {
    const min = this.row().stock?.min;
    return min === null || min === undefined ? '' : qtyText(min);
  });
  private readonly minValue = computed(() => parseQty(this.minText()));
  protected readonly minInvalid = computed(() => {
    const n = this.minValue();
    return n !== null && (Number.isNaN(n) || n < 0);
  });
  protected readonly minChanged = computed(() => {
    const n = this.minValue();
    return !this.minInvalid() && (n ?? null) !== (this.row().stock?.min ?? null);
  });
  protected readonly savingMin = signal(false);

  // Adjustment
  protected readonly kind = signal<AdjustKind>('loss');
  /** For "Otro": take boxes out (default) or put them in. */
  protected readonly direction = signal<'out' | 'in'>('out');
  protected readonly amount = signal('');
  protected readonly note = signal('');
  private readonly amountValue = computed(() => parseQty(this.amount()));
  protected readonly amountInvalid = computed(() => {
    const n = this.amountValue();
    return n !== null && (Number.isNaN(n) || n <= 0);
  });
  protected readonly delta = computed(() => {
    const n = this.amountValue();
    if (n === null || Number.isNaN(n) || n <= 0) return 0;
    return this.kind() === 'other' && this.direction() === 'in' ? n : -n;
  });
  protected readonly after = computed(() => roundQty(this.qty() + this.delta()));
  protected readonly saving = signal(false);
  protected readonly showInvalid = signal(false);
  protected readonly error = signal<ErrorKey | null>(null);

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  close(): void {
    this.dialog().nativeElement.close();
  }

  protected text(n: number): string {
    return qtyText(n);
  }

  protected signed(m: Move): string {
    return signedQty(m.qty);
  }

  protected when(m: Move): string {
    return whenText(m.at?.toDate?.() ?? null, this.t(), this.i18n.language());
  }

  protected async saveMin(): Promise<void> {
    if (this.savingMin() || this.minInvalid()) return;
    this.savingMin.set(true);
    this.error.set(null);
    try {
      const min = this.minValue();
      await this.inventory.setMin(this.row().item, min);
      const name = produceName(this.row().item);
      this.saved.emit(() => this.t().inventory.minSaved(name));
    } catch (e) {
      this.error.set(errorKey(e));
    } finally {
      this.savingMin.set(false);
    }
  }

  protected async saveAdjust(): Promise<void> {
    if (this.saving()) return;
    if (!this.delta()) {
      this.showInvalid.set(true);
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    try {
      await this.inventory.adjust(this.row().item, this.kind(), this.delta(), this.note());
      const name = produceName(this.row().item);
      const left = qtyText(this.after());
      this.amount.set('');
      this.note.set('');
      this.showInvalid.set(false);
      this.saved.emit(() => this.t().inventory.adjusted(name, left));
      this.moves.reload();
    } catch (e) {
      this.error.set(errorKey(e));
    } finally {
      this.saving.set(false);
    }
  }

  /** A click on the dialog itself (not its content) is a click on the backdrop. */
  protected onDialogClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.close();
  }
}

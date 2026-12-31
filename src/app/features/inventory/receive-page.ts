import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  LucideArrowLeft,
  LucideLoaderCircle,
  LucidePackage,
  LucidePlus,
  LucideRepeat,
  LucideSearch,
  LucideTrash2,
  LucideTruck,
} from '@lucide/angular';
import { SaveShortcut, SaveShortcutDirective } from '../../shared/ui/save-shortcut';
import { type ErrorKey, errorKey } from '../../core/auth/auth-errors';
import { todayIso } from '../../core/estimates/estimate';
import { I18nService } from '../../core/i18n/i18n.service';
import { parseQty, qtyText, roundQty } from '../../core/inventory/inventory';
import { InventoryService } from '../../core/inventory/inventory.service';
import { type Produce, matchesProduceSearch, produceName } from '../../core/produce/produce';
import { ProduceService } from '../../core/produce/produce.service';
import { formatMoney, parsePrice, priceText } from '../../core/products/product';
import { UnsavedChanges } from '../../core/session/unsaved-changes.service';
import { FormAlert } from '../../shared/ui/form-alert';
import { NoticeService } from '../../shared/ui/notice.service';
import { QtyStepper } from './qty-stepper';
import { ProduceNamePipe } from '../../shared/produce/produce-name.pipe';

interface Line {
  readonly item: Produce;
  readonly qty: string;
  readonly cost: string;
}

/** Goods that came in: adds the boxes to the stock (`/inventory/receive`). */
@Component({
  selector: 'app-receive-page',
  imports: [
    ProduceNamePipe,
    RouterLink,
    LucideArrowLeft,
    LucideLoaderCircle,
    LucidePlus,
    LucideRepeat,
    LucideSearch,
    LucideTrash2,
    FormAlert,
    QtyStepper,
    LucideTruck,
    LucidePackage,
    SaveShortcut,
    SaveShortcutDirective,
  ],
  templateUrl: './receive-page.html',
})
export class ReceivePage {
  private readonly inventory = inject(InventoryService);
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  private readonly notices = inject(NoticeService);
  protected readonly t = this.i18n.t;

  /** `?add=` an item id to start with. */
  readonly add = input<string>();

  private readonly produce = inject(ProduceService).watchAll();
  private readonly stock = this.inventory.watchStock().stock;
  protected readonly loadFailed = this.produce.error;

  protected readonly day = signal(todayIso());
  protected readonly supplier = signal('');
  protected readonly ref = signal('');
  protected readonly lines = signal<readonly Line[]>([]);
  protected readonly search = signal('');

  protected readonly saving = signal(false);
  protected readonly repeating = signal(false);
  protected readonly showInvalid = signal(false);
  protected readonly error = signal<ErrorKey | null>(null);
  protected readonly nothingToRepeat = signal(false);

  /** Items that fit the search and are not on the receipt yet (at most 8). */
  protected readonly matches = computed(() => {
    const q = this.search().trim();
    if (!q) return [];
    const taken = new Set(this.lines().map((l) => l.item.id));
    return (this.produce.items() ?? [])
      .filter((p) => !taken.has(p.id) && matchesProduceSearch(p, q))
      .sort((a, b) => Number(b.active) - Number(a.active))
      .slice(0, 8);
  });

  protected readonly totals = computed(() => {
    let boxes = 0;
    let money = 0;
    let priced = false;
    for (const l of this.lines()) {
      const q = parseQty(l.qty);
      if (q === null || Number.isNaN(q) || q <= 0) continue;
      boxes += q;
      const c = l.cost.trim() ? parsePrice(l.cost) : null;
      if (c) {
        money += q * c;
        priced = true;
      }
    }
    return { boxes: roundQty(boxes), money: priced ? formatMoney(money) : '' };
  });

  /** Lines whose boxes or cost are not numbers. */
  private readonly invalid = computed(() =>
    this.lines().filter((l) => {
      const q = parseQty(l.qty);
      return (
        q === null || Number.isNaN(q) || q <= 0 || (!!l.cost.trim() && parsePrice(l.cost) === null)
      );
    }),
  );

  constructor() {
    inject(UnsavedChanges).watch(() => this.lines().length > 0 && !this.saving());
    // Starts with the item asked for in the URL once the list is loaded.
    effect(() => {
      const id = this.add();
      const items = this.produce.items();
      if (!id || !items) return;
      const item = items.find((p) => p.id === id);
      untracked(() => {
        if (item && !this.lines().some((l) => l.item.id === id)) this.addItem(item, false);
      });
    });
  }

  protected have(p: Produce): string {
    const s = this.stock()?.get(p.id);
    return s ? qtyText(s.qty) : '0';
  }

  protected label(p: Produce): string {
    return produceName(p) + (p.unit ? ' ' + p.unit : '');
  }

  protected isBad(l: Line): boolean {
    return this.showInvalid() && this.invalid().includes(l);
  }

  protected lineTotal(l: Line): string {
    const q = parseQty(l.qty);
    const c = l.cost.trim() ? parsePrice(l.cost) : null;
    if (!q || Number.isNaN(q) || !c) return '';
    return formatMoney(q * c);
  }

  protected addItem(item: Produce, focus = true): void {
    this.lines.update((ls) => [...ls, { item, qty: '1', cost: '' }]);
    this.search.set('');
    if (focus) {
      queueMicrotask(() =>
        document.querySelector<HTMLInputElement>(`[data-line="${item.id}"] input`)?.focus(),
      );
    }
  }

  protected setQty(l: Line, qty: string): void {
    this.lines.update((ls) => ls.map((x) => (x.item.id === l.item.id ? { ...x, qty } : x)));
  }

  protected setCost(l: Line, cost: string): void {
    this.lines.update((ls) => ls.map((x) => (x.item.id === l.item.id ? { ...x, cost } : x)));
  }

  protected remove(l: Line): void {
    this.lines.update((ls) => ls.filter((x) => x.item.id !== l.item.id));
  }

  /** Copies the items of the last receipt, to change only the boxes. */
  protected async repeatLast(): Promise<void> {
    if (this.repeating()) return;
    this.repeating.set(true);
    this.nothingToRepeat.set(false);
    try {
      const last = await this.inventory.lastReceipt();
      const items = new Map((this.produce.items() ?? []).map((p) => [p.id, p]));
      const taken = new Set(this.lines().map((l) => l.item.id));
      const added: Line[] = [];
      for (const m of last) {
        const item = items.get(m.produceId);
        if (!item || taken.has(item.id)) continue;
        taken.add(item.id);
        added.push({ item, qty: qtyText(m.qty), cost: m.cost ? priceText(m.cost) : '' });
      }
      if (!added.length) this.nothingToRepeat.set(true);
      if (last[0]?.party && !this.supplier()) this.supplier.set(last[0].party);
      this.lines.update((ls) => [...ls, ...added]);
    } catch (e) {
      this.error.set(errorKey(e));
    } finally {
      this.repeating.set(false);
    }
  }

  protected async save(): Promise<void> {
    if (this.saving() || !this.lines().length) return;
    if (this.invalid().length) {
      this.showInvalid.set(true);
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    try {
      const lines = this.lines().map((l) => ({
        item: l.item,
        qty: parseQty(l.qty) ?? 0,
        cost: l.cost.trim() ? parsePrice(l.cost) : null,
      }));
      await this.inventory.receive({
        day: this.day() || todayIso(),
        supplier: this.supplier(),
        ref: this.ref(),
        lines,
      });
      const n = lines.length;
      const boxes = qtyText(this.totals().boxes);
      this.lines.set([]);
      this.notices.show({ tone: 'success', text: () => this.t().inventory.received(n, boxes) });
      await this.router.navigateByUrl('/inventory');
    } catch (e) {
      this.error.set(errorKey(e));
    } finally {
      this.saving.set(false);
    }
  }

  /** Enter in the search adds the first match. */
  protected onSearchKey(event: KeyboardEvent): void {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const first = this.matches()[0];
    if (first) this.addItem(first);
  }
}

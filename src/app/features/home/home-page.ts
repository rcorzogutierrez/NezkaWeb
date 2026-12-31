import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  LucideBookOpen,
  LucideCarrot,
  LucideChevronRight,
  LucideCircleCheck,
  LucideDynamicIcon,
  LucideFileSpreadsheet,
  LucideGlobe,
  LucideHistory,
  LucidePackage,
  LucidePackageOpen,
  LucidePackagePlus,
  LucideReceipt,
  LucideReceiptText,
  LucideTrendingUp,
  LucideTriangleAlert,
  LucideUserCog,
  LucideUserPlus,
  LucideUsers,
  LucideWarehouse,
  type LucideIcon,
} from '@lucide/angular';
import { AuthService } from '../../core/auth/auth.service';
import { countMissing, dayPart, firstName } from '../../core/dashboard/summary';
import { produceName } from '../../core/produce/produce';
import { I18nService } from '../../core/i18n/i18n.service';
import { qtyText, stockRows, toOrder } from '../../core/inventory/inventory';
import { InventoryService } from '../../core/inventory/inventory.service';
import { ProduceService } from '../../core/produce/produce.service';
import { ProductsService } from '../../core/products/products.service';
import {
  DESTINATIONS,
  type DestinationKey,
  destinationOf,
  recordKindOf,
} from '../../core/usage/destinations';
import { rank } from '../../core/usage/usage';
import { UsageService } from '../../core/usage/usage.service';
import { pendingChanges } from '../../core/website/pending-changes';
import { ShowcaseService } from '../../core/website/showcase.service';
import { FormAlert } from '../../shared/ui/form-alert';
import { CountAlert } from '../inventory/count-alert';

/** Shortcuts shown as cards; the rest go to "other screens". Phones show `PHONE_CARDS`. */
const CARDS = 8;
const PHONE_CARDS = 6;
/** Entries under "pick up where you left off". */
const RECENT_SHOWN = 5;

const ICONS: Record<DestinationKey, LucideIcon> = {
  produce: LucideCarrot,
  priceList: LucideReceiptText,
  inventory: LucideWarehouse,
  catalog: LucideBookOpen,
  products: LucidePackage,
  clients: LucideUsers,
  importSales: LucideFileSpreadsheet,
  newProduct: LucidePackagePlus,
  usda: LucideTrendingUp,
  receive: LucidePackageOpen,
  priceHistory: LucideHistory,
  newClient: LucideUserPlus,
  invoices: LucideReceipt,
  website: LucideGlobe,
  users: LucideUserCog,
};

interface Shortcut {
  readonly key: DestinationKey;
  readonly path: string;
  readonly icon: LucideIcon;
  readonly label: string;
  readonly hint: string;
}

interface Recent {
  readonly path: string;
  readonly icon: LucideIcon;
  readonly title: string;
  readonly detail: string;
  readonly when: string;
}

/**
 * The page after signing in, arranged by what each person uses: the screens they open most
 * as cards, the last things they opened, what needs attention, and the rest in small links.
 * Usage is counted in this browser (see `UsageService`), so it costs no Firebase reads.
 */
@Component({
  selector: 'app-home-page',
  imports: [
    RouterLink,
    LucideDynamicIcon,
    LucideChevronRight,
    LucideCircleCheck,
    LucideGlobe,
    LucideTriangleAlert,
    FormAlert,
    CountAlert,
  ],
  templateUrl: './home-page.html',
})
export class HomePage {
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(I18nService);
  private readonly usage = inject(UsageService).usage;
  protected readonly t = this.i18n.t;

  private readonly now = new Date();
  protected readonly cardsShown = CARDS;
  protected readonly phoneCards = PHONE_CARDS;

  private readonly products = inject(ProductsService).watchAll();
  private readonly produce = inject(ProduceService).watchAll();
  private readonly stock = inject(InventoryService).watchStock().stock;
  /** Changes not yet on the website: administrators publish it, so only they see them. */
  private readonly showcase = this.auth.isAdmin() ? inject(ShowcaseService).watch() : null;

  protected readonly loadFailed = this.products.error;

  private readonly missing = computed(() => countMissing(this.products.products() ?? []));

  /** Produce that is out or under its minimum, once the inventory is in use. */
  protected readonly toOrder = computed(() => {
    const stock = this.stock();
    if (!stock?.size) return [];
    return toOrder(stockRows(this.produce.items() ?? [], stock));
  });

  protected readonly websiteChanges = computed(() => {
    const published = this.showcase?.showcase();
    const products = this.products.products();
    if (!published || !products) return 0;
    return pendingChanges(published, products, published.showPrices).changes.length;
  });

  /** Every shortcut this person may use, most used first. */
  private readonly ranked = computed<readonly Shortcut[]>(() => {
    const h = this.t().home;
    const allowed = DESTINATIONS.filter((d) => !('admin' in d) || this.auth.isAdmin());
    const byKey = new Map(allowed.map((d) => [d.key as string, d]));
    const order = rank(this.usage(), [...byKey.keys()], Date.now());
    return order.map((key) => {
      const d = byKey.get(key)!;
      return {
        key: d.key,
        path: d.path,
        icon: ICONS[d.key],
        label: h.shortcut[d.key],
        hint: this.liveHint(d.key) ?? h.hint[d.key],
      };
    });
  });

  protected readonly cards = computed(() => this.ranked().slice(0, CARDS));
  protected readonly others = computed(() => this.ranked().slice(CARDS));

  /** The last screens and records opened, newest first. */
  protected readonly recent = computed<readonly Recent[]>(() => {
    const h = this.t().home;
    const now = Date.now();
    const list: Recent[] = [];
    for (const r of this.usage().recent) {
      const kind = recordKindOf(r.path);
      const destination = destinationOf(r.path);
      if (!destination || (kind && !r.title)) continue;
      list.push({
        path: r.path,
        icon: ICONS[destination.key],
        title: kind ? r.title! : h.shortcut[destination.key],
        detail: kind
          ? [h.recentKind[kind], kind === 'products' && r.detail ? h.recentRef(r.detail) : r.detail]
              .filter(Boolean)
              .join(' · ')
          : h.screen,
        when: this.ago(r.at, now),
      });
      if (list.length === RECENT_SHOWN) break;
    }
    return list;
  });

  protected readonly hasAttention = computed(
    () => this.toOrder().length > 0 || this.missing() > 0 || this.websiteChanges() > 0,
  );

  protected readonly firstToOrder = computed(() => {
    const r = this.toOrder()[0];
    return r
      ? this.t().home.attentionToOrderFirst(produceName(r.item), qtyText(r.stock?.qty ?? 0))
      : '';
  });

  protected readonly missingCount = this.missing;

  protected readonly greeting = computed(() => {
    const u = this.auth.user();
    const name = u ? firstName(u.name, u.email) : '';
    return this.t().home.greeting[dayPart(this.now.getHours())](name);
  });

  protected readonly todayText = computed(() =>
    new Intl.DateTimeFormat(this.locale(), {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(this.now),
  );

  /** A figure for the card when there is one worth seeing; otherwise the fixed hint. */
  private liveHint(key: DestinationKey): string | null {
    const h = this.t().home;
    if (key === 'inventory' && this.toOrder().length) return h.toOrderHint(this.toOrder().length);
    if (key === 'products' && this.missing()) return h.missingHint(this.missing());
    if (key === 'website' && this.websiteChanges()) return h.websiteHint(this.websiteChanges());
    return null;
  }

  /** "hace 20 minutos", "ayer", "hace 3 días"… */
  private ago(at: number, now: number): string {
    const minutes = Math.round((now - at) / 60_000);
    if (minutes < 1) return this.t().home.justNow;
    const rtf = new Intl.RelativeTimeFormat(this.locale(), { numeric: 'auto' });
    if (minutes < 60) return rtf.format(-minutes, 'minute');
    const hours = Math.round(minutes / 60);
    if (hours < 24) return rtf.format(-hours, 'hour');
    return rtf.format(-Math.round(hours / 24), 'day');
  }

  private locale(): string {
    return this.i18n.language() === 'es' ? 'es-US' : 'en-US';
  }
}

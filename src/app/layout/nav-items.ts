import {
  LucideBookOpen,
  LucideCarrot,
  LucideFileText,
  LucideGlobe,
  LucideHistory,
  LucideHouse,
  LucidePackage,
  LucideReceipt,
  LucideReceiptText,
  LucideUserCog,
  LucideUsers,
  LucideWarehouse,
  type LucideIcon,
} from '@lucide/angular';
import type { Messages } from '../core/i18n/messages.es';

export interface NavItem {
  readonly path: string;
  readonly label: keyof Messages['nav'];
  readonly icon: LucideIcon;
  /** Active only on this exact URL (the home page would otherwise match every page). */
  readonly exact?: boolean;
}

export interface NavGroup {
  /** Heading over the group; the first group (shared by both businesses) has none. */
  readonly label?: keyof Messages['nav'];
  readonly items: readonly NavItem[];
}

/**
 * Clients, estimates and invoices are shared; then each business has its own group: Nezka (branded
 * products with photo and UPC) and Produce (fresh fruits and vegetables).
 */
export const NAV_GROUPS: readonly NavGroup[] = [
  {
    items: [
      { path: '/', label: 'home', icon: LucideHouse, exact: true },
      { path: '/clients', label: 'clients', icon: LucideUsers },
      { path: '/estimates', label: 'estimates', icon: LucideFileText },
      { path: '/invoices', label: 'invoices', icon: LucideReceipt },
    ],
  },
  {
    label: 'nezka',
    items: [
      { path: '/products', label: 'products', icon: LucidePackage },
      { path: '/catalog', label: 'catalog', icon: LucideBookOpen },
    ],
  },
  {
    label: 'produce',
    items: [
      { path: '/produce', label: 'producePrices', icon: LucideCarrot },
      { path: '/inventory', label: 'inventory', icon: LucideWarehouse },
      { path: '/price-list', label: 'priceList', icon: LucideReceiptText },
      { path: '/price-history', label: 'priceHistory', icon: LucideHistory },
    ],
  },
];

export const ADMIN_NAV_ITEMS: readonly NavItem[] = [
  { path: '/users', label: 'users', icon: LucideUserCog },
  { path: '/website', label: 'website', icon: LucideGlobe },
];

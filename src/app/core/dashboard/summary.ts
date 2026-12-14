import type { Invoice } from '../invoices/invoice';
import { type Product, missingInfo } from '../products/product';

/** One client's share of what was invoiced in the year. */
export interface TopClient {
  readonly clientId: string;
  readonly name: string;
  readonly total: number;
  readonly invoices: number;
  /** Total relative to the first client in the list, 0 to 1, for the bar. */
  readonly share: number;
}

/** A sum of invoices and how many there are. */
export interface Amount {
  readonly total: number;
  readonly count: number;
}

/** An invoice on the home page, with whether its due date has passed. */
export interface RecentInvoice {
  readonly invoice: Invoice;
  readonly overdue: boolean;
}

/** What the home page shows, worked out from the live lists. */
export interface HomeSummary {
  /** Open invoices: what clients still owe. */
  readonly receivable: Amount;
  /** Open invoices whose due date has passed. */
  readonly overdue: Amount & {
    /** The one that has waited longest, and for how many days. */
    readonly oldest: { readonly invoice: Invoice; readonly days: number } | null;
  };
  readonly month: Amount;
  readonly year: Amount;
  /** Paid invoices of the year. */
  readonly paidYear: number;
  readonly recent: readonly RecentInvoice[];
  readonly topClients: readonly TopClient[];
  /** Active products lacking a UPC, photo, price… (see `missingInfo`). */
  readonly missingData: number;
  /** Active products added in the last `NEW_DAYS` days, newest first. */
  readonly newProducts: readonly Product[];
}

const RECENT = 5;
const TOP = 5;
const NEW_PRODUCTS = 4;
/** A product counts as new for this many days. */
export const NEW_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;

const cents = (n: number) => Math.round(n * 100) / 100;

function amount(list: readonly Invoice[]): Amount {
  return { total: cents(list.reduce((sum, i) => sum + i.total, 0)), count: list.length };
}

function createdMillis(p: Product): number {
  const at = p.createdAt as { toMillis?: () => number } | undefined;
  return typeof at?.toMillis === 'function' ? at.toMillis() : 0;
}

/** Whole days from one ISO date to a later one. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY);
}

/** Open and past its due date on `today` (ISO). */
export function isOverdue(i: Invoice, today: string): boolean {
  return i.status === 'open' && !!i.dueDate && i.dueDate < today;
}

/**
 * Totals and short lists for the home page. `invoices` come newest first, as
 * `InvoicesService.watchAll` gives them; `today` is the ISO date and `now` the time in
 * milliseconds, for which products are new.
 */
export function summarize(
  products: readonly Product[],
  invoices: readonly Invoice[],
  today: string,
  now: number,
): HomeSummary {
  const year = today.slice(0, 4);
  const month = today.slice(0, 7);
  const ofYear = invoices.filter((i) => i.date.startsWith(`${year}-`));
  const open = invoices.filter((i) => i.status === 'open');
  const late = open
    .filter((i) => isOverdue(i, today))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const byClient = new Map<string, { name: string; total: number; invoices: number }>();
  for (const i of ofYear) {
    const key = i.clientId || i.clientName;
    const entry = byClient.get(key) ?? { name: i.clientName, total: 0, invoices: 0 };
    entry.total += i.total;
    entry.invoices += 1;
    byClient.set(key, entry);
  }
  const ranked = [...byClient.entries()]
    .map(([clientId, c]) => ({ clientId, ...c, total: cents(c.total) }))
    .filter((c) => c.total > 0)
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
    .slice(0, TOP);
  const top = ranked[0]?.total ?? 0;

  const active = products.filter((p) => p.active);
  const oldest = late[0];

  return {
    receivable: amount(open),
    overdue: {
      ...amount(late),
      oldest: oldest ? { invoice: oldest, days: daysBetween(oldest.dueDate, today) } : null,
    },
    month: amount(invoices.filter((i) => i.date.startsWith(`${month}-`))),
    year: amount(ofYear),
    paidYear: amount(ofYear.filter((i) => i.status === 'paid')).total,
    recent: invoices.slice(0, RECENT).map((invoice) => ({
      invoice,
      overdue: isOverdue(invoice, today),
    })),
    topClients: ranked.map((c) => ({ ...c, share: top ? c.total / top : 0 })),
    missingData: active.filter((p) => missingInfo(p).length > 0).length,
    newProducts: active
      .filter((p) => createdMillis(p) > now - NEW_DAYS * DAY)
      .sort((a, b) => createdMillis(b) - createdMillis(a))
      .slice(0, NEW_PRODUCTS),
  };
}

export type DayPart = 'morning' | 'afternoon' | 'evening';

/** Morning until noon, afternoon until 7 PM, evening after. */
export function dayPart(hour: number): DayPart {
  if (hour < 12) return 'morning';
  return hour < 19 ? 'afternoon' : 'evening';
}

/** "Rafael" from "Rafael Corzo", or the part of the email before the @. */
export function firstName(name: string, email: string): string {
  return name.trim().split(/\s+/)[0] || email.split('@')[0] || '';
}

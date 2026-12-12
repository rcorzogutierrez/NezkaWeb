import type { SalesImport } from '../../core/inventory/inventory';
import type { Messages } from '../../core/i18n/messages.es';

/** "hoy", "ayer", "hace 5 días"; '' without a date. */
export function daysAgo(date: Date | null, t: Messages, now = new Date()): string {
  if (!date) return '';
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(now) - start(date)) / 86_400_000);
  return t.inventory.daysAgo(Math.max(0, days));
}

/** "11 dic" from YYYY-MM-DD. */
export function shortDay(iso: string, language: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return '';
  return new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short' }).format(
    new Date(y, m - 1, d),
  );
}

/** "11 dic · facturas 121301–121318". */
export function importSpan(last: SalesImport, t: Messages, language: string): string {
  const days =
    last.from && last.to && last.from !== last.to
      ? `${shortDay(last.from, language)} – ${shortDay(last.to, language)}`
      : shortDay(last.to || last.from, language) ||
        (last.at?.toDate ? shortDay(isoOf(last.at.toDate()), language) : '');
  const nums =
    last.firstNum && last.lastNum && last.firstNum !== last.lastNum
      ? t.inventory.invoiceRange(last.firstNum, last.lastNum)
      : last.firstNum
        ? t.inventory.invoiceOne(last.firstNum)
        : '';
  return [days, nums].filter(Boolean).join(' · ');
}

export function isoOf(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "hoy 9:14", "ayer 17:40", "10 dic 8:02". */
export function whenText(date: Date | null, t: Messages, language: string): string {
  const d = date ?? new Date();
  const now = new Date();
  const time = new Intl.DateTimeFormat(language, { hour: 'numeric', minute: '2-digit' }).format(d);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return `${t.produce.today} ${time}`;
  if (d.toDateString() === yesterday.toDateString()) return `${t.inventory.yesterday} ${time}`;
  const day = new Intl.DateTimeFormat(language, {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  }).format(d);
  return `${day} ${time}`;
}

/** "+20", "−6": the sign always shown, with a real minus. */
export function signedQty(qty: number): string {
  const n = Math.round(qty * 100) / 100;
  return n > 0 ? `+${n}` : `−${Math.abs(n)}`;
}

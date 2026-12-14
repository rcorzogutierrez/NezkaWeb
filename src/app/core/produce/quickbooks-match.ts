import { fold } from '../clients/client';
import type { Produce } from './produce';

type Item = readonly [code: string, name: string];

/** Words of a name, folded and singular ("Tomatoes" → "tomato"), without filler words. */
function words(text: string): string[] {
  return fold(text)
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !FILLER.has(w))
    .map(singular);
}

function singular(w: string): string {
  if (w.length <= 4) return w;
  if (w.endsWith('oes')) return w.slice(0, -2);
  return w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;
}

const FILLER = new Set([
  'de',
  'del',
  'la',
  'el',
  'and',
  'with',
  'w',
  'by',
  'per',
  'ct',
  'lb',
  'lbs',
  'oz',
]);

/** Same word, the same word cut short ("crown" / "crowns"), or one letter off ("arugula" / "arrugula"). */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  if (/\d/.test(a) || /\d/.test(b)) return false;
  if (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a))) return true;
  return a.length >= 5 && b.length >= 5 && oneEditApart(a, b);
}

function oneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/**
 * The QuickBooks items whose name looks like this produce item, best first (at most `max`).
 * Every word of the item's name counts; the numbers of its unit ("24 ct", "50 lbs") break ties.
 * An item needs at least half of the name's words to be suggested. Codes in `taken` (already
 * used by another produce item) are left out.
 */
export function suggestCodes(
  item: Pick<Produce, 'name' | 'unit'>,
  items: readonly Item[],
  taken: ReadonlySet<string> = new Set(),
  max = 3,
): Item[] {
  // Codes are compared in upper case, as produce stores them.
  const name = words(item.name).filter((w) => !/^\d+$/.test(w));
  if (!name.length) return [];
  const numbers = fold(item.unit).match(/\d+/g) ?? [];
  const scored: { item: Item; score: number }[] = [];
  for (const candidate of items) {
    if (taken.has(candidate[0].toUpperCase())) continue;
    const theirs = words(candidate[1]);
    const matched = name.filter((w) => theirs.some((t) => sameWord(w, t))).length;
    if (matched * 2 < name.length || !matched) continue;
    const extra = theirs.filter((t) => !/^\d+$/.test(t) && !name.some((w) => sameWord(w, t)));
    const sameNumbers = numbers.filter((n) => theirs.includes(n)).length;
    scored.push({
      item: candidate,
      score: (matched / name.length) * 10 + sameNumbers - extra.length * 0.5,
    });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.item[0].localeCompare(b.item[0]))
    .slice(0, max)
    .map((s) => s.item);
}

/** A produce item without a code and the QuickBooks items that look like it. */
export interface ProduceCodeChoice {
  readonly item: Produce;
  readonly options: readonly Item[];
}

/**
 * The produce items still without a code (and not set aside on this device), each with its
 * suggestions; `unmatched` counts those that look like nothing in the item list.
 */
export function pendingProduceCodes(
  produce: readonly Produce[],
  items: readonly Item[],
  skipped: ReadonlySet<string>,
): { readonly choose: ProduceCodeChoice[]; readonly unmatched: number } {
  const taken = new Set(produce.map((p) => p.code.trim().toUpperCase()).filter(Boolean));
  const choose: ProduceCodeChoice[] = [];
  let unmatched = 0;
  for (const item of produce) {
    if (item.code.trim() || skipped.has(item.id)) continue;
    const options = suggestCodes(item, items, taken);
    if (options.length) choose.push({ item, options });
    else unmatched++;
  }
  return { choose, unmatched };
}

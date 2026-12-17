/**
 * What each person uses most, kept in this browser only (no Firestore reads or writes): a
 * score per screen that halves every `HALF_LIFE_MS` without use ("frecency"), and the last
 * screens and records opened. The home page orders its shortcuts with it.
 */

/** A screen visit weighs half as much after this long. */
export const HALF_LIFE_MS = 14 * 24 * 60 * 60_000;
/** Recent entries kept; the home page shows fewer. */
export const RECENT_KEPT = 12;
/** Visits within this window to the same screen count once (reloads, back and forth). */
const SAME_VISIT_MS = 60_000;

export interface ScreenUse {
  /** Score at `at`; decays from then on. */
  readonly score: number;
  readonly at: number;
}

/** A screen or a record opened lately. Records carry the name seen when they were opened. */
export interface RecentEntry {
  readonly path: string;
  readonly at: number;
  readonly title?: string;
  readonly detail?: string;
}

export interface Usage {
  readonly screens: Readonly<Record<string, ScreenUse>>;
  readonly recent: readonly RecentEntry[];
}

export const EMPTY_USAGE: Usage = { screens: {}, recent: [] };

/** The score of `use` at time `now`. */
export function scoreAt(use: ScreenUse | undefined, now: number): number {
  if (!use) return 0;
  return use.score * 0.5 ** (Math.max(0, now - use.at) / HALF_LIFE_MS);
}

/** One more visit to `key` at `now`. */
export function addVisit(usage: Usage, key: string, now: number): Usage {
  const before = usage.screens[key];
  if (before && now - before.at < SAME_VISIT_MS) return usage;
  return {
    ...usage,
    screens: { ...usage.screens, [key]: { score: scoreAt(before, now) + 1, at: now } },
  };
}

/** `entry` first in the recent list, replacing an older entry for the same path. */
export function addRecent(usage: Usage, entry: RecentEntry): Usage {
  const before = usage.recent.find((r) => r.path === entry.path);
  const merged: RecentEntry = {
    ...entry,
    title: entry.title ?? before?.title,
    detail: entry.detail ?? before?.detail,
  };
  return {
    ...usage,
    recent: [merged, ...usage.recent.filter((r) => r.path !== entry.path)].slice(0, RECENT_KEPT),
  };
}

/** `keys` ordered by score at `now`; ties keep the order given (the default order). */
export function rank(usage: Usage, keys: readonly string[], now: number): string[] {
  const score = new Map(keys.map((k) => [k, scoreAt(usage.screens[k], now)]));
  return keys
    .map((k, i) => ({ k, i }))
    .sort((a, b) => score.get(b.k)! - score.get(a.k)! || a.i - b.i)
    .map(({ k }) => k);
}

/** Path without query, hash or trailing slash. */
export function cleanPath(url: string): string {
  const path = url.split(/[?#]/)[0] ?? '';
  return path.length > 1 ? path.replace(/\/+$/, '') : path || '/';
}

/** Data from storage, or empty when missing or not what is expected. */
export function parseUsage(raw: string | null): Usage {
  if (!raw) return EMPTY_USAGE;
  try {
    const data = JSON.parse(raw) as Partial<Usage>;
    const screens: Record<string, ScreenUse> = {};
    for (const [k, v] of Object.entries(data.screens ?? {})) {
      if (typeof v?.score === 'number' && typeof v?.at === 'number') screens[k] = v;
    }
    const recent = (Array.isArray(data.recent) ? data.recent : [])
      .filter((r) => typeof r?.path === 'string' && typeof r?.at === 'number')
      .slice(0, RECENT_KEPT);
    return { screens, recent };
  } catch {
    return EMPTY_USAGE;
  }
}

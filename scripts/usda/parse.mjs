// Turns the rows of a USDA MyMarketNews (MARS) terminal market report into the compact document
// the app reads: one line per commodity, package, origin, variety and size, with its low and
// high price for each of the last days. Pure functions, tested in parse.test.mjs.

/** Miami terminal market reports: fruits (MH_FV010) and vegetables with herbs (MH_FV020). */
export const REPORTS = [
  { slug: '2310', id: 'fruits', name: 'MH_FV010' },
  { slug: '2311', id: 'vegetables', name: 'MH_FV020' },
];

/** Days of history kept per line. */
export const DAYS = 30;

/** Firestore documents hold at most 1 MiB; this leaves room for field names and overhead. */
export const MAX_BYTES = 850_000;

/** Herbs come in the vegetables report; these commodities go to their own group. */
const HERBS = new Set(
  [
    'anise',
    'arugula',
    'basil',
    'celeriac',
    'celery root',
    'chervil',
    'chives',
    'cilantro',
    'cipolinos',
    'dill',
    'dry eschalot',
    'eschalots',
    'horseradish',
    'lemon grass',
    'lemongrass',
    'marjoram',
    'mint',
    'oregano',
    'recao',
    'culantro',
    'rosemary',
    'sage',
    'salsify',
    'savory',
    'sorrel',
    'tarragon',
    'thyme',
    'watercress',
    'parsley',
  ].map((s) => s.toLowerCase()),
);

/** Field names are compared in lower case without spaces, dashes or underscores. */
function norm(key) {
  return String(key)
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

/** A getter that finds a field by any of its usual names. */
function reader(row) {
  const map = new Map(Object.entries(row).map(([k, v]) => [norm(k), v]));
  return (...names) => {
    for (const n of names) {
      const v = map.get(norm(n));
      if (v !== undefined && v !== null && String(v).trim() !== '') return v;
    }
    return undefined;
  };
}

function text(value) {
  return value === undefined ? '' : String(value).replace(/\s+/g, ' ').trim();
}

/** "COSTA RICA" -> "Costa Rica"; text already in mixed case stays as it is. */
export function tidy(value) {
  const s = text(value);
  if (!s || s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/(^|[\s,(/-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
}

function price(value) {
  if (value === undefined) return null;
  const n = typeof value === 'number' ? value : Number(String(value).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

/** "12/16/2026", "2026-12-16" or "2026-12-16T00:00:00" -> "2026-12-16"; anything else null. */
export function isoDate(value) {
  const s = text(value);
  let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

function slug(value) {
  return text(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** The id of a line, saved on the paired produce items: stable from one day to the next. */
export function lineKey(report, parts) {
  return [report, ...parts.map(slug)].join('~').slice(0, 200);
}

/** Every object with a "commodity" field, wherever the response nests them. */
export function rowsOf(body, depth = 0) {
  if (depth > 4 || body === null || typeof body !== 'object') return [];
  if (Array.isArray(body)) return body.flatMap((b) => rowsOf(b, depth + 1));
  if (Object.keys(body).some((k) => norm(k) === 'commodity')) return [body];
  return Object.values(body).flatMap((v) => rowsOf(v, depth + 1));
}

/**
 * The document for one report: the dates (oldest first, at most `days`) and one line per
 * commodity/package/origin/variety/size, with `lo` and `hi` aligned with the dates (null on a
 * day without that line). Several rows of one line on one day keep the lowest low and the
 * highest high.
 */
export function buildReport(report, rows, days = DAYS) {
  const lines = new Map();
  const allDates = new Set();
  for (const row of rows) {
    const get = reader(row);
    const date = isoDate(get('report_date', 'report_begin_date', 'published_date', 'date'));
    const commodity = tidy(get('commodity'));
    if (!date || !commodity) continue;
    const lo =
      price(get('low_price', 'price_low', 'low')) ?? price(get('mostly_low_price', 'mostly_low'));
    const hi =
      price(get('high_price', 'price_high', 'high')) ??
      price(get('mostly_high_price', 'mostly_high')) ??
      lo;
    const low = lo ?? hi;
    if (low === null || hi === null) continue;
    const variety = tidy(get('variety'));
    const subVariety = tidy(get('sub_variety', 'subvariety'));
    const pkg = text(get('package', 'pkg'));
    const origin = tidy(get('origin', 'origin_state', 'state'));
    const size = text(get('item_size', 'size'));
    const fullVariety = [variety, subVariety].filter(Boolean).join(' ');
    const key = lineKey(report.id, [commodity, pkg, origin, fullVariety, size]);
    const groupField = text(get('group', 'commodity_group', 'category')).toLowerCase();
    const group =
      report.id === 'fruits'
        ? 'fruits'
        : groupField.includes('herb') || HERBS.has(commodity.toLowerCase())
          ? 'herbs'
          : 'vegetables';
    let line = lines.get(key);
    if (!line) {
      line = {
        key,
        group,
        commodity,
        variety: fullVariety,
        package: pkg,
        origin,
        size,
        byDate: new Map(),
      };
      lines.set(key, line);
    }
    const prev = line.byDate.get(date);
    line.byDate.set(date, prev ? [Math.min(prev[0], low), Math.max(prev[1], hi)] : [low, hi]);
    allDates.add(date);
  }
  let dates = [...allDates].sort().slice(-days);
  const build = () => {
    const out = [];
    for (const line of lines.values()) {
      const lo = dates.map((d) => line.byDate.get(d)?.[0] ?? null);
      if (lo.every((v) => v === null)) continue;
      const { byDate, ...rest } = line;
      out.push({ ...rest, lo, hi: dates.map((d) => byDate.get(d)?.[1] ?? null) });
    }
    return out.sort(
      (a, b) =>
        a.commodity.localeCompare(b.commodity, 'en') ||
        a.package.localeCompare(b.package, 'en') ||
        a.origin.localeCompare(b.origin, 'en') ||
        a.variety.localeCompare(b.variety, 'en') ||
        a.size.localeCompare(b.size, 'en', { numeric: true }),
    );
  };
  let out = build();
  while (dates.length > 1 && JSON.stringify(out).length > MAX_BYTES) {
    dates = dates.slice(1);
    out = build();
  }
  return {
    report: report.name,
    slug: report.slug,
    reportDate: dates.at(-1) ?? null,
    dates,
    lines: out,
  };
}

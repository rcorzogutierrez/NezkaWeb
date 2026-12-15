import { isIsoDate, todayIso } from '../estimates/estimate';

/**
 * "What came in": the days of goods received that the price list can be limited to, so a
 * customer who asks what arrived gets just those items.
 */
export const ARRIVAL_RANGES = ['today', 'yesterday', 'week', 'day'] as const;
export type ArrivalRange = (typeof ARRIVAL_RANGES)[number];

export function isArrivalRange(value: unknown): value is ArrivalRange {
  return typeof value === 'string' && (ARRIVAL_RANGES as readonly string[]).includes(value);
}

/** First and last day, YYYY-MM-DD, both included. */
export interface DaySpan {
  readonly from: string;
  readonly to: string;
}

/**
 * The days of a range: today, yesterday, the last 7 days (today included) or the day picked.
 * A missing or invalid picked day falls back to today.
 */
export function arrivalSpan(range: ArrivalRange, now: Date, picked = ''): DaySpan {
  const day = (offset: number) =>
    todayIso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
  switch (range) {
    case 'today':
      return { from: day(0), to: day(0) };
    case 'yesterday':
      return { from: day(-1), to: day(-1) };
    case 'week':
      return { from: day(-6), to: day(0) };
    case 'day': {
      const d = isIsoDate(picked) ? picked : day(0);
      return { from: d, to: d };
    }
  }
}

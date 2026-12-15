import { arrivalSpan, isArrivalRange } from './arrivals';

describe('arrivalSpan', () => {
  const now = new Date(2026, 0, 3, 9, 30);

  it('covers today, yesterday and the last 7 days', () => {
    expect(arrivalSpan('today', now)).toEqual({ from: '2026-01-03', to: '2026-01-03' });
    expect(arrivalSpan('yesterday', now)).toEqual({ from: '2026-01-02', to: '2026-01-02' });
    expect(arrivalSpan('week', now)).toEqual({ from: '2025-12-28', to: '2026-01-03' });
  });

  it('uses the picked day, or today when it is not a date', () => {
    expect(arrivalSpan('day', now, '2025-11-20')).toEqual({ from: '2025-11-20', to: '2025-11-20' });
    expect(arrivalSpan('day', now, '2025-02-30')).toEqual({ from: '2026-01-03', to: '2026-01-03' });
  });

  it('knows its ranges', () => {
    expect(isArrivalRange('week')).toBe(true);
    expect(isArrivalRange('month')).toBe(false);
  });
});

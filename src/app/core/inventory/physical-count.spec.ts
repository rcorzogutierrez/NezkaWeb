import {
  countAlert,
  countDayLabel,
  countSummary,
  knownCounters,
  toPhysicalCount,
  workingDaysBetween,
} from './physical-count';
import { testCount } from '../../../testing/physical-count-service.mock';

describe('physical count', () => {
  it('counts Monday to Saturday between two days, both left out', () => {
    // Fri 25 Dec 2026 → Thu 31 Dec: Sat 26, Mon 28, Tue 29, Wed 30 (Sunday 27 does not count).
    expect(workingDaysBetween('2026-12-25', '2026-12-31')).toBe(4);
    expect(workingDaysBetween('2026-12-26', '2026-12-28')).toBe(0);
    expect(workingDaysBetween('2026-12-30', '2026-12-31')).toBe(0);
  });

  it('warns after four working days without a finished count', () => {
    const counts = [testCount({ day: '2026-12-25', status: 'adjusted', countedBy: 'Luis' })];
    expect(countAlert(counts, '2026-12-30')).toBeNull();
    expect(countAlert(counts, '2026-12-31')).toEqual({ days: 4, last: counts[0] });
  });

  it('does not take an open count as done, and warns when there was never one', () => {
    expect(countAlert([], '2026-12-31')).toEqual({ days: 0, last: null });
    const counts = [
      testCount({ day: '2026-12-31', status: 'open' }),
      testCount({ day: '2026-12-24', status: 'saved' }),
    ];
    expect(countAlert(counts, '2026-12-31')?.last?.day).toBe('2026-12-24');
    expect(countAlert([testCount({ day: '2026-12-31', status: 'done' })], '2026-12-31')).toBeNull();
  });

  it('sums short and over, leaving out first counts', () => {
    expect(
      countSummary([
        { counted: 4, diff: -2, initial: false },
        { counted: 9, diff: 1, initial: false },
        { counted: 7, diff: 0, initial: false },
        { counted: 3, diff: 3, initial: true },
        { counted: null, diff: null, initial: false },
      ]),
    ).toEqual({ counted: 4, total: 5, diffs: 2, short: 2, over: 1 });
  });

  it('reads a stored count and skips bad values', () => {
    const c = toPhysicalCount('2026-12-31', {
      day: '2026-12-31',
      status: 'weird',
      countedBy: 'Luis',
      counts: { banana: 4, leek: -1, kiwi: 'x' },
      lines: [{ id: 'banana', counted: 4, app: 6, reason: 'nope' }, { id: '' }],
    });
    expect(c.status).toBe('open');
    expect([...c.counts]).toEqual([['banana', 4]]);
    expect(c.lines).toHaveLength(1);
    expect(c.lines[0].reason).toBe('count');
  });

  it('offers the names typed before, newest first, once each', () => {
    expect(
      knownCounters([
        testCount({ countedBy: 'Luis' }),
        testCount({ countedBy: 'Rafa' }),
        testCount({ countedBy: 'Luis' }),
      ]),
    ).toEqual(['Luis', 'Rafa']);
  });

  it('shows the day short, with the weekday when asked', () => {
    expect(countDayLabel('2026-12-31', 'en')).toBe('Dec 31');
    expect(countDayLabel('2026-12-31', 'en', true)).toBe('Thu, Dec 31');
    expect(countDayLabel('2026-12-31', 'es')).toBe('31 dic');
  });
});

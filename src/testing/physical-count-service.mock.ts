import { signal } from '@angular/core';
import { vi } from 'vitest';
import type { CountLine } from '../app/core/inventory/inventory.service';
import type { CountedLine, PhysicalCount } from '../app/core/inventory/physical-count';
import {
  type CountChange,
  PhysicalCountService,
} from '../app/core/inventory/physical-count.service';

export function testCount(overrides: Partial<PhysicalCount> = {}): PhysicalCount {
  return {
    day: '2026-12-31',
    status: 'open',
    countedBy: 'Luis',
    counts: new Map(),
    brandCounts: new Map(),
    startedAt: null,
    updatedAt: null,
    updatedByName: 'Luis',
    finishedAt: null,
    closedAt: null,
    closedByName: '',
    lines: [],
    ...overrides,
  };
}

/** PhysicalCountService without Firebase: a list of counts in a signal and spies. */
export function createPhysicalCountServiceMock(list: readonly PhysicalCount[] = []) {
  const counts = signal<readonly PhysicalCount[] | undefined>(list);
  return {
    counts,
    watch: vi.fn(() => ({ counts: counts.asReadonly(), error: signal(false).asReadonly() })),
    start: vi.fn(async (day: string, countedBy: string) => {
      counts.update((l) => [testCount({ day, countedBy }), ...(l ?? [])]);
    }),
    saveCounts: vi.fn<
      (day: string, changes: ReadonlyMap<string, CountChange>, countedBy?: string) => Promise<void>
    >(async () => undefined),
    finish: vi.fn<(day: string) => Promise<void>>(async () => undefined),
    close: vi.fn<
      (
        count: PhysicalCount,
        lines: readonly CountedLine[],
        toAdjust: readonly CountLine[],
        adjust: boolean,
        note: string,
      ) => Promise<void>
    >(async () => undefined),
  };
}

export type PhysicalCountServiceMock = ReturnType<typeof createPhysicalCountServiceMock>;

export function providePhysicalCountServiceMock(mock = createPhysicalCountServiceMock()) {
  return { provide: PhysicalCountService, useValue: mock };
}

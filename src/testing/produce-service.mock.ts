import { signal } from '@angular/core';
import { vi } from 'vitest';
import type { Produce, ProduceData } from '../app/core/produce/produce';
import { type ProduceChange, ProduceService } from '../app/core/produce/produce.service';

export function testProduce(overrides: Partial<Produce> = {}): Produce {
  return {
    id: 'leek',
    code: '',
    name: 'Leek',
    unit: 'case',
    category: 'vegetables',
    price: 33,
    active: true,
    priceUpdatedAt: null,
    ...overrides,
  };
}

/** ProduceService without Firebase: a fixed list and spies. */
export function createProduceServiceMock(list: readonly Produce[] = []) {
  const items = signal<readonly Produce[] | undefined>(list);
  return {
    items,
    watchAll: vi.fn(() => ({ items: items.asReadonly(), error: signal(false).asReadonly() })),
    get: vi.fn(async (id: string) => items()?.find((p) => p.id === id) ?? null),
    save: vi.fn(
      async (...args: [string | undefined, ProduceData, Produce?]) => args[0] ?? 'new-id',
    ),
    saveChanges: vi.fn<
      (changes: readonly ProduceChange[], current: readonly Produce[]) => Promise<void>
    >(async () => undefined),
    seed: vi.fn<(items: readonly ProduceData[]) => Promise<void>>(async () => undefined),
    remove: vi.fn(async () => undefined),
  };
}

export type ProduceServiceMock = ReturnType<typeof createProduceServiceMock>;

export function provideProduceServiceMock(mock: ProduceServiceMock) {
  return { provide: ProduceService, useValue: mock };
}

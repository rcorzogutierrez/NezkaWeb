import { signal } from '@angular/core';
import { vi } from 'vitest';
import type { Move, SalesImport, Stock } from '../app/core/inventory/inventory';
import {
  type CountLine,
  InventoryService,
  type Receipt,
  type SaleToApply,
} from '../app/core/inventory/inventory.service';
import type { ItemMap, SalesLine } from '../app/core/inventory/qb-sales';
import type { Produce } from '../app/core/produce/produce';

export function testStock(overrides: Partial<Stock> = {}): Stock {
  return { id: 'leek', qty: 7, min: null, lastInAt: null, countedAt: null, ...overrides };
}

export function testMove(overrides: Partial<Move> = {}): Move {
  return {
    id: 'm1',
    produceId: 'leek',
    name: 'Leek',
    unit: 'case',
    category: 'vegetables',
    kind: 'in',
    qty: 10,
    after: 10,
    day: '2026-12-12',
    ref: 'R-1',
    party: 'Pedro',
    cost: null,
    entryId: 'e1',
    at: null,
    by: 'ana',
    byName: 'Ana',
    ...overrides,
  };
}

/** InventoryService without Firebase: a fixed stock and spies. */
export function createInventoryServiceMock(
  stockList: readonly Stock[] = [],
  moves: readonly Move[] = [],
  options: { map?: ItemMap; imported?: ReadonlySet<string>; last?: SalesImport | null } = {},
) {
  const stock = signal<ReadonlyMap<string, Stock> | undefined>(
    new Map(stockList.map((s) => [s.id, s])),
  );
  return {
    stock,
    watchStock: vi.fn(() => ({ stock: stock.asReadonly(), error: signal(false).asReadonly() })),
    receive: vi.fn<(r: Receipt) => Promise<void>>(async () => undefined),
    adjust: vi.fn<(item: Produce, kind: string, qty: number, note: string) => Promise<void>>(
      async () => undefined,
    ),
    count: vi.fn<(lines: readonly CountLine[], note: string) => Promise<void>>(
      async () => undefined,
    ),
    setMin: vi.fn<(item: Produce, min: number | null) => Promise<void>>(async () => undefined),
    importSales: vi.fn<
      (
        fileName: string,
        apply: readonly SaleToApply[],
        all: readonly SalesLine[],
        pairings: ReadonlyMap<string, { item: string; produceId: string | null }>,
      ) => Promise<number>
    >(async (_f, apply) => apply.length),
    movesSince: vi.fn<(start: Date | null) => Promise<readonly Move[]>>(async () => moves),
    movesOf: vi.fn(async (id: string) => moves.filter((m) => m.produceId === id)),
    arrivedIds: vi.fn(
      async (span: { from: string; to: string }) =>
        new Set(
          moves
            .filter((m) => m.kind === 'in' && m.day >= span.from && m.day <= span.to)
            .map((m) => m.produceId),
        ) as ReadonlySet<string>,
    ),
    lastReceipt: vi.fn(async () => moves.filter((m) => m.kind === 'in')),
    lastImport: vi.fn(async () => options.last ?? null),
    itemMap: vi.fn(async () => options.map ?? new Map()),
    importedKeys: vi.fn(async () => options.imported ?? new Set<string>()),
  };
}

export type InventoryServiceMock = ReturnType<typeof createInventoryServiceMock>;

export function provideInventoryServiceMock(mock: InventoryServiceMock) {
  return { provide: InventoryService, useValue: mock };
}

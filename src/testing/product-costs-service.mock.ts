import { signal } from '@angular/core';
import { vi } from 'vitest';
import { ProductCostsService } from '../app/core/products/product-costs.service';

/** ProductCostsService without Firebase: fixed costs by product id and spies. */
export function createProductCostsServiceMock(initial: Record<string, number> = {}) {
  const costs = signal<ReadonlyMap<string, number> | undefined>(new Map(Object.entries(initial)));
  return {
    costs,
    watchAll: vi.fn(() => costs.asReadonly()),
    get: vi.fn(async (id: string) => costs()?.get(id) ?? 0),
    set: vi.fn(async (id: string, cost: number) => void [id, cost]),
  };
}

export type ProductCostsServiceMock = ReturnType<typeof createProductCostsServiceMock>;

export function provideProductCostsServiceMock(mock = createProductCostsServiceMock()) {
  return { provide: ProductCostsService, useValue: mock };
}

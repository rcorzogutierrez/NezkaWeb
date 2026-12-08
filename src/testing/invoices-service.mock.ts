import { signal } from '@angular/core';
import { vi } from 'vitest';
import type { Estimate } from '../app/core/estimates/estimate';
import { type Invoice, type InvoiceData, invoiceFromEstimate } from '../app/core/invoices/invoice';
import { InvoicesService } from '../app/core/invoices/invoices.service';
import { testEstimate } from './estimates-service.mock';

export function testInvoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: '121286',
    ...invoiceFromEstimate(testEstimate({ status: 'accepted' }), '121286', '2026-12-07'),
    ...overrides,
  };
}

/** InvoicesService without Firebase: a fixed list and spies. */
export function createInvoicesServiceMock(list: readonly Invoice[] = []) {
  const invoices = signal<readonly Invoice[] | undefined>(list);
  return {
    invoices,
    watchAll: vi.fn(() => ({
      invoices: invoices.asReadonly(),
      error: signal(false).asReadonly(),
    })),
    get: vi.fn(async (id: string) => invoices()?.find((i) => i.id === id) ?? null),
    forEstimate: vi.fn(
      async (estimateId: string) => invoices()?.find((i) => i.estimateId === estimateId) ?? null,
    ),
    createFromEstimate: vi.fn(async (estimate: Estimate) => {
      void estimate;
      return '121287';
    }),
    update: vi.fn(async (id: string, data: InvoiceData) => {
      void id;
      void data;
    }),
    remove: vi.fn(async () => undefined),
  };
}

export type InvoicesServiceMock = ReturnType<typeof createInvoicesServiceMock>;

export function provideInvoicesServiceMock(mock: InvoicesServiceMock) {
  return { provide: InvoicesService, useValue: mock };
}

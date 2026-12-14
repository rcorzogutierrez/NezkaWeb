import { signal } from '@angular/core';
import { vi } from 'vitest';
import type { Client } from '../app/core/clients/client';
import { type EstimateLine, totals } from '../app/core/estimates/estimate';
import { type Invoice, type InvoiceData } from '../app/core/invoices/invoice';
import { InvoicesService } from '../app/core/invoices/invoices.service';

/** One Nezka line: 10 boxes of Mango Pulp at $24. */
export function testLine(overrides: Partial<EstimateLine> = {}): EstimateLine {
  return {
    kind: 'product',
    produceId: '',
    listPrice: 0,
    productId: 'mango',
    ref: '12',
    description: 'Mango Pulp',
    upc: '612789567096',
    size: '14 OZ',
    pack: '24',
    boxes: 10,
    pricePerBox: 24,
    pricePerUnit: 1,
    ...overrides,
  };
}

export function testInvoice(overrides: Partial<Invoice> = {}): Invoice {
  const lines = overrides.lines ?? [testLine()];
  const sums = totals(lines);
  return {
    id: '121286',
    number: '121286',
    clientId: 'tree',
    clientName: 'Tree Logistics',
    clientBranch: '',
    reference: 'Quote request',
    date: '2026-12-07',
    poNumber: '',
    terms: 'Net 15',
    dueDate: '2026-12-22',
    shipTo: '',
    status: 'open',
    notes: '',
    totalBoxes: sums.boxes,
    total: sums.total,
    ...overrides,
    lines,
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
    nextNumber: vi.fn(async () => '121287'),
    create: vi.fn(async (data: InvoiceData, client: Client) => {
      void data;
      void client;
      return '121287';
    }),
    update: vi.fn(async (id: string, data: InvoiceData, client: Client, headerOnly = false) => {
      void id;
      void data;
      void client;
      void headerOnly;
    }),
    remove: vi.fn(async () => undefined),
  };
}

export type InvoicesServiceMock = ReturnType<typeof createInvoicesServiceMock>;

export function provideInvoicesServiceMock(mock: InvoicesServiceMock) {
  return { provide: InvoicesService, useValue: mock };
}

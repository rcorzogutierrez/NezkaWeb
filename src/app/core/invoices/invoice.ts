import type { Timestamp } from 'firebase/firestore';
import { fold } from '../clients/client';
import {
  type Estimate,
  type EstimateLine,
  isIsoDate,
  normalizeEstimate,
  toLine,
  todayIso,
  totals,
} from '../estimates/estimate';

/** Open until the client pays it. */
export const INVOICE_STATUSES = ['open', 'paid'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

/** What a person edits on an invoice. Its lines come from the estimate it was made from. */
export interface InvoiceData {
  /** ISO date, `yyyy-mm-dd`. */
  readonly date: string;
  /** Purchase order number from the client; may be empty. */
  readonly poNumber: string;
  /** "Net 15", as printed. */
  readonly terms: string;
  /** ISO date when the payment is due. */
  readonly dueDate: string;
  /** Delivery address when it is not the billing one; may be empty. */
  readonly shipTo: string;
  readonly status: InvoiceStatus;
  readonly notes: string;
}

/**
 * Document `invoices/{number}`: the id IS the invoice number, so two invoices can never share
 * one. Made from an accepted estimate, whose client and lines it copies.
 */
export interface Invoice extends InvoiceData {
  readonly id: string;
  readonly number: string;
  readonly estimateId: string;
  readonly estimateNumber: string;
  readonly clientId: string;
  readonly clientName: string;
  readonly clientBranch: string;
  readonly reference: string;
  readonly lines: readonly EstimateLine[];
  readonly totalBoxes: number;
  readonly total: number;
  readonly createdAt?: Timestamp;
  readonly updatedAt?: Timestamp;
}

export const INVOICES_COLLECTION = 'invoices';

/** The company's invoices were at 121285 when the app took over (7 Dec 2026). */
export const FIRST_INVOICE_NUMBER = 121286;
export const DEFAULT_TERMS = 'Net 15';

/** Limits `firestore.rules` checks too. */
export const INVOICE_MAX_LENGTH = { poNumber: 40, terms: 40, shipTo: 300, notes: 2000 } as const;

/** Next number of the series: one after the highest numeric one, never below the first. */
export function nextInvoiceNumber(existing: readonly string[]): string {
  const used = existing.filter((n) => /^\d+$/.test(n)).map(Number);
  return String(Math.max(FIRST_INVOICE_NUMBER - 1, ...used) + 1);
}

export function isValidInvoiceNumber(number: string): boolean {
  return /^\d{1,12}$/.test(number.trim());
}

/** "Net 15" is due 15 days after the date; other terms leave the due date as it is. */
export function dueFromTerms(date: string, terms: string): string | null {
  const days = /^\s*net\s*(\d{1,3})\s*$/i.exec(terms)?.[1];
  if (!days || !isIsoDate(date)) return null;
  const [y, m, d] = date.split('-').map(Number);
  const due = new Date(Date.UTC(y, m - 1, d + Number(days)));
  return due.toISOString().slice(0, 10);
}

/** A new invoice for an estimate: same client and lines, dated today, Net 15. */
export function invoiceFromEstimate(e: Estimate, number: string, today = todayIso()) {
  const lines = normalizeEstimate({ ...e, lines: e.lines }).lines;
  const sums = totals(lines);
  return {
    number,
    estimateId: e.id,
    estimateNumber: e.number,
    clientId: e.clientId,
    clientName: e.clientName,
    clientBranch: e.clientBranch,
    reference: e.reference,
    lines,
    totalBoxes: sums.boxes,
    total: sums.total,
    date: today,
    poNumber: '',
    terms: DEFAULT_TERMS,
    dueDate: dueFromTerms(today, DEFAULT_TERMS) ?? today,
    shipTo: '',
    status: 'open' as InvoiceStatus,
    notes: '',
  };
}

export function normalizeInvoice(data: InvoiceData): InvoiceData {
  return {
    date: data.date,
    poNumber: data.poNumber.trim(),
    terms: data.terms.trim(),
    dueDate: data.dueDate,
    shipTo: data.shipTo.trim(),
    status: data.status,
    notes: data.notes.trim(),
  };
}

function text(data: Record<string, unknown>, key: string): string {
  const v = data[key];
  return typeof v === 'string' ? v : '';
}

export function toInvoice(id: string, data: Record<string, unknown>): Invoice {
  const lines = Array.isArray(data['lines'])
    ? (data['lines'] as Record<string, unknown>[]).map(toLine)
    : [];
  const sums = totals(lines);
  const status = data['status'] as InvoiceStatus;
  return {
    id,
    number: text(data, 'number') || id,
    estimateId: text(data, 'estimateId'),
    estimateNumber: text(data, 'estimateNumber'),
    clientId: text(data, 'clientId'),
    clientName: text(data, 'clientName'),
    clientBranch: text(data, 'clientBranch'),
    reference: text(data, 'reference'),
    lines,
    totalBoxes: sums.boxes,
    total: sums.total,
    date: text(data, 'date'),
    poNumber: text(data, 'poNumber'),
    terms: text(data, 'terms'),
    dueDate: text(data, 'dueDate'),
    shipTo: text(data, 'shipTo'),
    status: INVOICE_STATUSES.includes(status) ? status : 'open',
    notes: text(data, 'notes'),
    createdAt: data['createdAt'] as Timestamp | undefined,
    updatedAt: data['updatedAt'] as Timestamp | undefined,
  };
}

/** Newest first: by date, then by number. */
export function compareInvoices(a: Invoice, b: Invoice): number {
  return b.date.localeCompare(a.date) || Number(b.number) - Number(a.number);
}

/** Number, client, P.O., estimate or any line. */
export function matchesInvoiceSearch(i: Invoice, search: string): boolean {
  const words = fold(search).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = fold(
    [
      i.number,
      i.clientName,
      i.clientBranch,
      i.poNumber,
      i.estimateNumber,
      ...i.lines.flatMap((l) => [l.ref, l.description]),
    ].join(' '),
  );
  return words.every((w) => haystack.includes(w));
}

/** `Invoice_121286_Luis Five Star.pdf`. */
export function invoiceFileName(i: Pick<Invoice, 'number' | 'clientName'>): string {
  const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '').trim();
  return `Invoice_${safe(i.number)}_${safe(i.clientName) || 'client'}.pdf`;
}

/** Thrown when another invoice already has the number. */
export class InvoiceNumberTakenError extends Error {
  constructor(readonly number: string) {
    super(`Invoice number taken: ${number}`);
    this.name = 'InvoiceNumberTakenError';
  }
}

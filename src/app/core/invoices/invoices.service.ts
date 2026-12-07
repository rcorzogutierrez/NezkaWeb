import { DestroyRef, Service, inject, signal } from '@angular/core';
import type { Estimate } from '../estimates/estimate';
import { FIREBASE_AUTH } from '../firebase/firebase.providers';
import { FirestoreLoader } from '../firebase/firestore.loader';
import {
  INVOICES_COLLECTION,
  type Invoice,
  type InvoiceData,
  InvoiceNumberTakenError,
  compareInvoices,
  invoiceFromEstimate,
  nextInvoiceNumber,
  normalizeInvoice,
  toInvoice,
} from './invoice';

/** Invoices in Firestore. Every active user reads, creates and edits them; admins delete. */
@Service()
export class InvoicesService {
  private readonly auth = inject(FIREBASE_AUTH);
  private readonly firestore = inject(FirestoreLoader);

  /** Live list, newest first, while the calling component is alive. */
  watchAll(destroyRef = inject(DestroyRef)) {
    const invoices = signal<readonly Invoice[] | undefined>(undefined);
    const error = signal(false);
    let stop: (() => void) | null = null;
    let destroyed = false;
    destroyRef.onDestroy(() => {
      destroyed = true;
      stop?.();
    });
    this.firestore.load().then(
      ({ db, collection, onSnapshot }) => {
        if (destroyed) return;
        stop = onSnapshot(
          collection(db, INVOICES_COLLECTION),
          (snap) =>
            invoices.set(snap.docs.map((d) => toInvoice(d.id, d.data())).sort(compareInvoices)),
          () => error.set(true),
        );
      },
      () => error.set(true),
    );
    return { invoices: invoices.asReadonly(), error: error.asReadonly() };
  }

  async get(id: string): Promise<Invoice | null> {
    const { db, doc, getDoc } = await this.firestore.load();
    const snap = await getDoc(doc(db, INVOICES_COLLECTION, id));
    return snap.exists() ? toInvoice(snap.id, snap.data()) : null;
  }

  /** The invoice made from an estimate, if there is one. */
  async forEstimate(estimateId: string): Promise<Invoice | null> {
    const { db, collection, getDocs, query, where } = await this.firestore.load();
    const snap = await getDocs(
      query(collection(db, INVOICES_COLLECTION), where('estimateId', '==', estimateId)),
    );
    const first = snap.docs[0];
    return first ? toInvoice(first.id, first.data()) : null;
  }

  async nextNumber(): Promise<string> {
    const { db, collection, getDocs } = await this.firestore.load();
    const snap = await getDocs(collection(db, INVOICES_COLLECTION));
    return nextInvoiceNumber(snap.docs.map((d) => d.id));
  }

  /**
   * Turns an estimate into a new invoice with the next number. If someone takes that number at
   * the same moment, it tries the following one. Returns the new invoice's number (its id).
   */
  async createFromEstimate(estimate: Estimate): Promise<string> {
    const { db, doc, runTransaction, serverTimestamp } = await this.firestore.load();
    const uid = this.auth.currentUser?.uid ?? null;
    let number = await this.nextNumber();
    for (let attempt = 0; ; attempt++) {
      const ref = doc(db, INVOICES_COLLECTION, number);
      const values = invoiceFromEstimate(estimate, number);
      try {
        await runTransaction(db, async (tx) => {
          if ((await tx.get(ref)).exists()) throw new InvoiceNumberTakenError(number);
          tx.set(ref, {
            ...values,
            lines: values.lines.map((l) => ({ ...l })),
            createdAt: serverTimestamp(),
            createdBy: uid,
            updatedAt: serverTimestamp(),
            updatedBy: uid,
          });
        });
        return number;
      } catch (error) {
        if (!(error instanceof InvoiceNumberTakenError) || attempt >= 4) throw error;
        number = String(Number(number) + 1);
      }
    }
  }

  async update(id: string, data: InvoiceData): Promise<void> {
    const { db, doc, updateDoc, serverTimestamp } = await this.firestore.load();
    await updateDoc(doc(db, INVOICES_COLLECTION, id), {
      ...normalizeInvoice(data),
      updatedAt: serverTimestamp(),
      updatedBy: this.auth.currentUser?.uid ?? null,
    });
  }

  /** Administrators only (enforced by the rules). */
  async remove(id: string): Promise<void> {
    const { db, doc, deleteDoc } = await this.firestore.load();
    await deleteDoc(doc(db, INVOICES_COLLECTION, id));
  }
}

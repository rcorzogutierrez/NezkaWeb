import { DestroyRef, Service, inject } from '@angular/core';
import type { Client } from '../clients/client';
import { FIREBASE_AUTH } from '../firebase/firebase.providers';
import { FirestoreLoader } from '../firebase/firestore.loader';
import { SharedListener } from '../firebase/shared-listener';
import {
  ESTIMATES_COLLECTION,
  ESTIMATE_NUMBERS_COLLECTION,
  EstimateNumberTakenError,
  type Estimate,
  type EstimateData,
  compareEstimates,
  nextNumber,
  normalizeEstimate,
  numberKey,
  toEstimate,
  totals,
} from './estimate';

/** Estimates (proformas) in Firestore. Every active user reads and edits them; admins delete. */
@Service()
export class EstimatesService {
  private readonly auth = inject(FIREBASE_AUTH);
  private readonly firestore = inject(FirestoreLoader);

  /** One listener shared by every page that shows estimates (Estimates, Home). */
  private readonly live = new SharedListener<readonly Estimate[]>(
    this.auth,
    this.firestore,
    ({ db, collection, onSnapshot }, next, fail) =>
      onSnapshot(
        collection(db, ESTIMATES_COLLECTION),
        (snap) => next(snap.docs.map((d) => toEstimate(d.id, d.data())).sort(compareEstimates)),
        fail,
      ),
  );

  /** Live list, newest first, while the calling component is alive. */
  watchAll(destroyRef = inject(DestroyRef)) {
    const { value, error } = this.live.watch(destroyRef);
    return { estimates: value, error };
  }

  async get(id: string): Promise<Estimate | null> {
    const loaded = this.live.current()?.find((e) => e.id === id);
    if (loaded) return loaded;
    const { db, doc, getDoc } = await this.firestore.load();
    const snap = await getDoc(doc(db, ESTIMATES_COLLECTION, id));
    return snap.exists() ? toEstimate(snap.id, snap.data()) : null;
  }

  /**
   * Every estimate number. Uses the live list when a page has it open, unless `fresh`: after a
   * number turned out to be taken, the server is asked again so the retry sees the new one.
   */
  private async numbers(fresh = false): Promise<string[]> {
    const loaded = fresh ? undefined : this.live.current();
    if (loaded) return loaded.map((e) => e.number);
    const { db, collection, getDocs } = await this.firestore.load();
    const snap = await getDocs(collection(db, ESTIMATES_COLLECTION));
    return snap.docs.map((d) => String(d.data()['number'] ?? ''));
  }

  /** The next free PF-<year>-NNNN number. */
  async nextNumber(year: number, fresh = false): Promise<string> {
    return nextNumber(year, await this.numbers(fresh));
  }

  /**
   * Creates or updates an estimate and reserves its number in the same transaction, so no
   * other estimate can take it. With `autoNumber` (a new estimate that kept the suggested
   * number) a number taken meanwhile is replaced by the next free one; otherwise it throws
   * `EstimateNumberTakenError`. Returns the id and the number saved.
   */
  async save(
    id: string | undefined,
    data: EstimateData,
    client: Pick<Client, 'name' | 'branch'>,
    options: { autoNumber?: boolean } = {},
  ): Promise<{ id: string; number: string }> {
    let clean = normalizeEstimate(data);
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.write(id, clean, client);
      } catch (error) {
        if (!(error instanceof EstimateNumberTakenError) || !options.autoNumber || attempt >= 4) {
          throw error;
        }
        const year = Number(clean.date.slice(0, 4));
        clean = { ...clean, number: await this.nextNumber(year, true) };
      }
    }
  }

  private async write(
    id: string | undefined,
    clean: EstimateData,
    client: Pick<Client, 'name' | 'branch'>,
  ): Promise<{ id: string; number: string }> {
    const { db, collection, doc, runTransaction, serverTimestamp } = await this.firestore.load();
    const ref = id ? doc(db, ESTIMATES_COLLECTION, id) : doc(collection(db, ESTIMATES_COLLECTION));
    const uid = this.auth.currentUser?.uid ?? null;
    const sums = totals(clean.lines);
    const values = {
      ...clean,
      lines: clean.lines.map((l) => ({ ...l })),
      clientName: client.name,
      clientBranch: client.branch,
      totalBoxes: sums.boxes,
      total: sums.total,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    };
    const claimRef = doc(db, ESTIMATE_NUMBERS_COLLECTION, numberKey(clean.number));
    await runTransaction(db, async (tx) => {
      const claim = await tx.get(claimRef);
      if (claim.exists() && claim.data()['estimateId'] !== ref.id) {
        throw new EstimateNumberTakenError(clean.number);
      }
      // A changed number frees the old one.
      const current = id ? await tx.get(ref) : null;
      const oldNumber = current?.exists() ? String(current.data()['number'] ?? '') : '';
      const oldRef =
        oldNumber && numberKey(oldNumber) !== claimRef.id
          ? doc(db, ESTIMATE_NUMBERS_COLLECTION, numberKey(oldNumber))
          : null;
      const oldClaim = oldRef ? await tx.get(oldRef) : null;

      if (!claim.exists()) tx.set(claimRef, { estimateId: ref.id });
      if (oldRef && oldClaim?.exists() && oldClaim.data()['estimateId'] === ref.id) {
        tx.delete(oldRef);
      }
      if (id) tx.update(ref, values);
      else tx.set(ref, { ...values, createdAt: serverTimestamp(), createdBy: uid });
    });
    return { id: ref.id, number: clean.number };
  }

  /** Administrators only (enforced by the rules). */
  async remove(id: string): Promise<void> {
    const { db, doc, runTransaction } = await this.firestore.load();
    const ref = doc(db, ESTIMATES_COLLECTION, id);
    await runTransaction(db, async (tx) => {
      const current = await tx.get(ref);
      const number = current.exists() ? String(current.data()['number'] ?? '') : '';
      const claimRef = number ? doc(db, ESTIMATE_NUMBERS_COLLECTION, numberKey(number)) : null;
      const claim = claimRef ? await tx.get(claimRef) : null;
      tx.delete(ref);
      // Frees the number, so a new estimate can use it again.
      if (claimRef && claim?.exists() && claim.data()['estimateId'] === id) tx.delete(claimRef);
    });
  }
}

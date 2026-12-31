import { DestroyRef, Service, inject } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { FIREBASE_AUTH } from '../firebase/firebase.providers';
import { FirestoreLoader } from '../firebase/firestore.loader';
import { SharedListener } from '../firebase/shared-listener';
import { INVENTORY_MAX } from './inventory';
import { type CountLine, InventoryService } from './inventory.service';
import {
  COUNTS_COLLECTION,
  COUNT_MAX,
  type CountedLine,
  type PhysicalCount,
  toPhysicalCount,
} from './physical-count';

/**
 * Counts kept on screen: the newest, about four months of daily counts. The history pages
 * through them on the device.
 */
const COUNTS_LIMIT = 120;

/**
 * What changed of one item in the count: its boxes (null: cleared) and, for an item counted by
 * brand, each brand's boxes (undefined: not counted by brand, left as it is).
 */
export interface CountChange {
  readonly total: number | null;
  readonly brands?: Readonly<Record<string, number>> | null;
}

/** The daily physical counts: typed in the warehouse, reviewed, then adjusted or kept. */
@Service()
export class PhysicalCountService {
  private readonly auth = inject(FIREBASE_AUTH);
  private readonly session = inject(AuthService);
  private readonly firestore = inject(FirestoreLoader);
  private readonly inventory = inject(InventoryService);

  /** The newest counts, newest first: one listener for the history, the count and the alert. */
  private readonly live = new SharedListener<readonly PhysicalCount[]>(
    this.auth,
    this.firestore,
    ({ db, collection, onSnapshot, query, orderBy, limit }, next, fail) =>
      onSnapshot(
        query(collection(db, COUNTS_COLLECTION), orderBy('day', 'desc'), limit(COUNTS_LIMIT)),
        (snap) => next(snap.docs.map((d) => toPhysicalCount(d.id, d.data()))),
        fail,
      ),
  );

  watch(destroyRef = inject(DestroyRef)) {
    const { value, error } = this.live.watch(destroyRef);
    return { counts: value, error };
  }

  private who() {
    return {
      updatedBy: this.auth.currentUser?.uid ?? null,
      updatedByName: (this.session.user()?.name ?? '').slice(0, INVENTORY_MAX.byName),
    };
  }

  /** Starts the day's count, or leaves the one already started as it is. */
  async start(day: string, countedBy: string): Promise<void> {
    const { db, doc, runTransaction, serverTimestamp } = await this.firestore.load();
    const ref = doc(db, COUNTS_COLLECTION, day);
    await runTransaction(db, async (tx) => {
      if ((await tx.get(ref)).exists()) return;
      tx.set(ref, {
        day,
        status: 'open',
        countedBy: countedBy.trim().slice(0, COUNT_MAX.countedBy),
        counts: {},
        startedAt: serverTimestamp(),
        startedBy: this.auth.currentUser?.uid ?? null,
        updatedAt: serverTimestamp(),
        ...this.who(),
      });
    });
  }

  /**
   * Saves the boxes typed since the last save (null: the count was cleared), and who counts.
   * Only those items change, so two phones counting at once do not undo each other. An item
   * counted by brand saves its brands and their sum.
   */
  async saveCounts(
    day: string,
    changes: ReadonlyMap<string, CountChange>,
    countedBy?: string,
  ): Promise<void> {
    const { db, doc, updateDoc, deleteField, serverTimestamp } = await this.firestore.load();
    const data: Record<string, unknown> = { updatedAt: serverTimestamp(), ...this.who() };
    for (const [id, change] of changes) {
      data[`counts.${id}`] = change.total ?? deleteField();
      if (change.brands !== undefined) {
        const brands = Object.entries(change.brands ?? {});
        data[`brandCounts.${id}`] = brands.length ? Object.fromEntries(brands) : deleteField();
      }
    }
    if (countedBy !== undefined) {
      data['countedBy'] = countedBy.trim().slice(0, COUNT_MAX.countedBy);
    }
    await updateDoc(doc(db, COUNTS_COLLECTION, day), data);
  }

  /** The person counting is done: it waits for the review. */
  async finish(day: string): Promise<void> {
    const { db, doc, updateDoc, serverTimestamp } = await this.firestore.load();
    await updateDoc(doc(db, COUNTS_COLLECTION, day), {
      status: 'done',
      finishedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      ...this.who(),
    });
  }

  /**
   * Closes the count. With `adjust`, the stock of each counted item becomes what was counted,
   * and each change is a movement saying who, when and why. The count keeps every line with
   * what the app said before, and who closed it.
   */
  async close(
    count: PhysicalCount,
    lines: readonly CountedLine[],
    toAdjust: readonly CountLine[],
    adjust: boolean,
    note: string,
  ): Promise<void> {
    if (adjust && toAdjust.length) await this.inventory.count(toAdjust, note);
    const { db, doc, updateDoc, serverTimestamp } = await this.firestore.load();
    const who = this.who();
    await updateDoc(doc(db, COUNTS_COLLECTION, count.day), {
      status: adjust ? 'adjusted' : 'saved',
      lines: lines.slice(0, COUNT_MAX.items).map((l) => ({
        id: l.id,
        name: l.name.slice(0, 120),
        unit: l.unit.slice(0, 40),
        category: l.category,
        counted: l.counted,
        app: l.app,
        reason: l.reason,
        initial: l.initial,
        ...(l.brands.length
          ? { brands: l.brands.map((b) => ({ brand: b.brand.slice(0, 40), counted: b.counted })) }
          : {}),
      })),
      closedAt: serverTimestamp(),
      closedBy: who.updatedBy,
      closedByName: who.updatedByName,
      updatedAt: serverTimestamp(),
      ...who,
    });
  }
}

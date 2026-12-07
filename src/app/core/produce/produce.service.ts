import { DestroyRef, Service, type WritableSignal, inject, signal } from '@angular/core';
import { onAuthStateChanged } from 'firebase/auth';
import { FIREBASE_AUTH } from '../firebase/firebase.providers';
import { FirestoreLoader } from '../firebase/firestore.loader';
import {
  PRODUCE_COLLECTION,
  type Produce,
  type ProduceData,
  compareProduce,
  normalizeProduce,
  toProduce,
} from './produce';

/** How long the shared listener stays open after the last page that uses it closes. */
const KEEP_ALIVE_MS = 5 * 60_000;
/** Firestore takes at most 500 writes in one batch. */
const BATCH_LIMIT = 450;

interface LiveList {
  readonly uid: string | undefined;
  readonly items: WritableSignal<readonly Produce[] | undefined>;
  readonly error: WritableSignal<boolean>;
  users: number;
  idle?: ReturnType<typeof setTimeout>;
  stop: (() => void) | null;
  closed: boolean;
}

/** A price or availability change typed on the Prices page. */
export interface ProduceChange {
  readonly id: string;
  readonly price: number | null;
  readonly active: boolean;
}

/** Fresh produce (fruits and vegetables) and its prices, in Firestore. */
@Service()
export class ProduceService {
  private readonly auth = inject(FIREBASE_AUTH);
  private readonly firestore = inject(FirestoreLoader);

  /**
   * One live listener shared by the Prices and Price list pages, like the products one: it costs
   * one read per item when it starts and one per changed item after that, and stays open a few
   * minutes after the last page leaves so going back and forth costs nothing.
   */
  private live: LiveList | null = null;

  constructor() {
    onAuthStateChanged(this.auth, (user) => {
      if (this.live && user?.uid !== this.live.uid) this.close(this.live);
    });
  }

  /** Every item, sorted by group and name, while the calling component is alive. */
  watchAll(destroyRef = inject(DestroyRef)) {
    const live = (this.live ??= this.open());
    live.users++;
    clearTimeout(live.idle);
    destroyRef.onDestroy(() => {
      live.users--;
      if (live.users > 0 || live !== this.live) return;
      live.idle = setTimeout(() => this.close(live), KEEP_ALIVE_MS);
    });
    return { items: live.items.asReadonly(), error: live.error.asReadonly() };
  }

  private open(): LiveList {
    const live: LiveList = {
      uid: this.auth.currentUser?.uid,
      items: signal(undefined),
      error: signal(false),
      users: 0,
      stop: null,
      closed: false,
    };
    const fail = () => {
      live.error.set(true);
      if (this.live === live) this.live = null;
      live.stop?.();
    };
    this.firestore.load().then(({ db, collection, onSnapshot }) => {
      if (live.closed) return;
      live.stop = onSnapshot(
        collection(db, PRODUCE_COLLECTION),
        (snap) =>
          live.items.set(snap.docs.map((d) => toProduce(d.id, d.data())).sort(compareProduce)),
        fail,
      );
    }, fail);
    return live;
  }

  private close(live: LiveList): void {
    live.closed = true;
    clearTimeout(live.idle);
    live.stop?.();
    if (this.live === live) this.live = null;
  }

  async get(id: string): Promise<Produce | null> {
    const loaded = this.live?.items()?.find((p) => p.id === id);
    if (loaded) return loaded;
    const { db, doc, getDoc } = await this.firestore.load();
    const snap = await getDoc(doc(db, PRODUCE_COLLECTION, id));
    return snap.exists() ? toProduce(snap.id, snap.data()) : null;
  }

  /** Creates or updates one item. Returns its id. */
  async save(id: string | undefined, data: ProduceData, before?: Produce): Promise<string> {
    const { db, collection, doc, setDoc, updateDoc, serverTimestamp } = await this.firestore.load();
    const ref = id ? doc(db, PRODUCE_COLLECTION, id) : doc(collection(db, PRODUCE_COLLECTION));
    const uid = this.auth.currentUser?.uid ?? null;
    const values = normalizeProduce(data);
    const stamp = { updatedAt: serverTimestamp(), updatedBy: uid };
    if (id) {
      const priceChanged = before?.price !== values.price;
      await updateDoc(ref, {
        ...values,
        ...stamp,
        ...(priceChanged ? { priceUpdatedAt: serverTimestamp() } : {}),
      });
    } else {
      await setDoc(ref, {
        ...values,
        ...stamp,
        priceUpdatedAt: values.price === null ? null : serverTimestamp(),
        createdAt: serverTimestamp(),
        createdBy: uid,
      });
    }
    return ref.id;
  }

  /** Saves the prices and availability typed on the Prices page, all together. */
  async saveChanges(changes: readonly ProduceChange[], current: readonly Produce[]): Promise<void> {
    const { db, doc, writeBatch, serverTimestamp } = await this.firestore.load();
    const uid = this.auth.currentUser?.uid ?? null;
    const byId = new Map(current.map((p) => [p.id, p]));
    for (let i = 0; i < changes.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      for (const change of changes.slice(i, i + BATCH_LIMIT)) {
        const before = byId.get(change.id);
        const price =
          change.price === null || change.price <= 0 ? null : Math.round(change.price * 100) / 100;
        batch.update(doc(db, PRODUCE_COLLECTION, change.id), {
          price,
          active: change.active,
          updatedAt: serverTimestamp(),
          updatedBy: uid,
          ...(before?.price !== price ? { priceUpdatedAt: serverTimestamp() } : {}),
        });
      }
      await batch.commit();
    }
  }

  /** Loads the starting list into an empty collection. */
  async seed(items: readonly ProduceData[]): Promise<void> {
    const { db, collection, doc, writeBatch, serverTimestamp } = await this.firestore.load();
    const uid = this.auth.currentUser?.uid ?? null;
    for (let i = 0; i < items.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      for (const item of items.slice(i, i + BATCH_LIMIT)) {
        const values = normalizeProduce(item);
        batch.set(doc(collection(db, PRODUCE_COLLECTION)), {
          ...values,
          priceUpdatedAt: values.price === null ? null : serverTimestamp(),
          createdAt: serverTimestamp(),
          createdBy: uid,
          updatedAt: serverTimestamp(),
          updatedBy: uid,
        });
      }
      await batch.commit();
    }
  }

  /** Administrators only (enforced by the rules). */
  async remove(id: string): Promise<void> {
    const { db, doc, deleteDoc } = await this.firestore.load();
    await deleteDoc(doc(db, PRODUCE_COLLECTION, id));
  }
}

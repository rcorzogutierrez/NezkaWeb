import { DestroyRef, Service, inject } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { FIREBASE_AUTH } from '../firebase/firebase.providers';
import { FirestoreLoader } from '../firebase/firestore.loader';
import { SharedListener } from '../firebase/shared-listener';
import {
  PRICE_HISTORY_COLLECTION,
  PRICE_HISTORY_MAX_BY_NAME,
  type PriceChange,
  compareChanges,
  toPriceChange,
} from './price-history';
import {
  PRODUCE_COLLECTION,
  PRODUCE_MAX,
  type Produce,
  type ProduceData,
  cleanBrands,
  compareProduce,
  normalizeProduce,
  toProduce,
} from './produce';
import {
  type AddPhotoOutcome,
  PRODUCE_PHOTOS_COLLECTION,
  PRODUCE_PHOTOS_MAX,
  type PreparedPhoto,
  dataUrlToBlob,
  toPhotoRefs,
} from './produce-photos';

/** Firestore takes at most 500 writes in one batch. */
const BATCH_LIMIT = 450;
/** Each price change on the Prices page writes the item and a history entry. */
const CHANGES_PER_BATCH = 200;
/** Most entries the history page reads at once. */
const HISTORY_LIMIT = 2000;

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
  private readonly session = inject(AuthService);

  /**
   * One live listener shared by the Prices, Price list, estimate and inventory pages, like the
   * products one: going back and forth between them costs no new reads.
   */
  private readonly live = new SharedListener<readonly Produce[]>(
    this.auth,
    this.firestore,
    ({ db, collection, onSnapshot }, next, fail) =>
      onSnapshot(
        collection(db, PRODUCE_COLLECTION),
        (snap) => next(snap.docs.map((d) => toProduce(d.id, d.data())).sort(compareProduce)),
        fail,
      ),
  );

  /** Every item, sorted by group and name, while the calling component is alive. */
  watchAll(destroyRef = inject(DestroyRef)) {
    const { value, error } = this.live.watch(destroyRef);
    return { items: value, error };
  }

  async get(id: string): Promise<Produce | null> {
    const loaded = this.live.current()?.find((p) => p.id === id);
    if (loaded) return loaded;
    const { db, doc, getDoc } = await this.firestore.load();
    const snap = await getDoc(doc(db, PRODUCE_COLLECTION, id));
    return snap.exists() ? toProduce(snap.id, snap.data()) : null;
  }

  /** Creates or updates one item, and records its price change. Returns its id. */
  async save(id: string | undefined, data: ProduceData, before?: Produce): Promise<string> {
    const { db, collection, doc, writeBatch, serverTimestamp } = await this.firestore.load();
    const ref = id ? doc(db, PRODUCE_COLLECTION, id) : doc(collection(db, PRODUCE_COLLECTION));
    const uid = this.auth.currentUser?.uid ?? null;
    const values = normalizeProduce(data);
    const stamp = { updatedAt: serverTimestamp(), updatedBy: uid };
    const oldPrice = id ? (before?.price ?? null) : null;
    const priceChanged = oldPrice !== values.price;
    const batch = writeBatch(db);
    if (id) {
      batch.update(ref, {
        ...values,
        ...stamp,
        ...(priceChanged ? { priceUpdatedAt: serverTimestamp(), previousPrice: oldPrice } : {}),
      });
    } else {
      batch.set(ref, {
        ...values,
        ...stamp,
        priceUpdatedAt: values.price === null ? null : serverTimestamp(),
        createdAt: serverTimestamp(),
        createdBy: uid,
      });
    }
    if (priceChanged) {
      batch.set(doc(collection(db, PRICE_HISTORY_COLLECTION)), {
        ...this.historyEntry(ref.id, values, oldPrice, values.price),
        at: serverTimestamp(),
      });
    }
    await batch.commit();
    return ref.id;
  }

  /** What a history entry holds besides its time. */
  private historyEntry(
    produceId: string,
    item: Pick<ProduceData, 'name' | 'unit' | 'category'>,
    before: number | null,
    after: number | null,
  ) {
    return {
      produceId,
      name: item.name,
      unit: item.unit,
      category: item.category,
      before,
      after,
      by: this.auth.currentUser?.uid ?? null,
      byName: (this.session.user()?.name ?? '').slice(0, PRICE_HISTORY_MAX_BY_NAME),
    };
  }

  /** Saves the prices and availability typed on the Prices page, all together. */
  async saveChanges(changes: readonly ProduceChange[], current: readonly Produce[]): Promise<void> {
    const { db, collection, doc, writeBatch, serverTimestamp } = await this.firestore.load();
    const uid = this.auth.currentUser?.uid ?? null;
    const byId = new Map(current.map((p) => [p.id, p]));
    for (let i = 0; i < changes.length; i += CHANGES_PER_BATCH) {
      const batch = writeBatch(db);
      for (const change of changes.slice(i, i + CHANGES_PER_BATCH)) {
        const before = byId.get(change.id);
        const price =
          change.price === null || change.price <= 0 ? null : Math.round(change.price * 100) / 100;
        const oldPrice = before?.price ?? null;
        const priceChanged = !!before && oldPrice !== price;
        batch.update(doc(db, PRODUCE_COLLECTION, change.id), {
          price,
          active: change.active,
          updatedAt: serverTimestamp(),
          updatedBy: uid,
          ...(priceChanged ? { priceUpdatedAt: serverTimestamp(), previousPrice: oldPrice } : {}),
        });
        if (priceChanged) {
          batch.set(doc(collection(db, PRICE_HISTORY_COLLECTION)), {
            ...this.historyEntry(change.id, before, oldPrice, price),
            at: serverTimestamp(),
          });
        }
      }
      await batch.commit();
    }
  }

  /**
   * Keeps a photo with an item, for every user. The same picture (same fingerprint) never goes
   * in twice, and an item keeps at most PRODUCE_PHOTOS_MAX. Returns the new photo's id with
   * 'added', or the photo already there with 'duplicate'.
   */
  async addPhoto(
    produceId: string,
    photo: PreparedPhoto,
  ): Promise<{ outcome: AddPhotoOutcome; id?: string }> {
    const { db, collection, doc, runTransaction, serverTimestamp } = await this.firestore.load();
    const uid = this.auth.currentUser?.uid ?? null;
    const itemRef = doc(db, PRODUCE_COLLECTION, produceId);
    const photoRef = doc(collection(db, PRODUCE_PHOTOS_COLLECTION));
    return runTransaction(db, async (tx) => {
      const snap = await tx.get(itemRef);
      const photos = toPhotoRefs(snap.data()?.['photos']);
      const same = photos.find((p) => p.hash === photo.hash);
      if (same) return { outcome: 'duplicate' as const, id: same.id };
      if (photos.length >= PRODUCE_PHOTOS_MAX) return { outcome: 'full' as const };
      tx.set(photoRef, {
        produceId,
        hash: photo.hash,
        data: photo.data,
        createdAt: serverTimestamp(),
        createdBy: uid,
      });
      tx.update(itemRef, {
        photos: [...photos, { id: photoRef.id, hash: photo.hash, thumb: photo.thumb }],
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
      return { outcome: 'added' as const, id: photoRef.id };
    });
  }

  /** Takes a photo off an item, for every user. */
  async removePhoto(produceId: string, photoId: string): Promise<void> {
    const { db, doc, runTransaction, serverTimestamp } = await this.firestore.load();
    const uid = this.auth.currentUser?.uid ?? null;
    const itemRef = doc(db, PRODUCE_COLLECTION, produceId);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(itemRef);
      const photos = toPhotoRefs(snap.data()?.['photos']);
      tx.update(itemRef, {
        photos: photos.filter((p) => p.id !== photoId),
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
      tx.delete(doc(db, PRODUCE_PHOTOS_COLLECTION, photoId));
    });
  }

  /** The kept picture of a photo, as a JPEG Blob; null when it is gone. */
  async photoBlob(photoId: string): Promise<Blob | null> {
    const { db, doc, getDoc } = await this.firestore.load();
    const snap = await getDoc(doc(db, PRODUCE_PHOTOS_COLLECTION, photoId));
    const data = snap.exists() ? snap.data()['data'] : null;
    return typeof data === 'string' && data.startsWith('data:image/') ? dataUrlToBlob(data) : null;
  }

  /** Every price change of one item, newest first. */
  async historyOf(produceId: string): Promise<readonly PriceChange[]> {
    const { db, collection, getDocs, query, where } = await this.firestore.load();
    const snap = await getDocs(
      query(collection(db, PRICE_HISTORY_COLLECTION), where('produceId', '==', produceId)),
    );
    return snap.docs.map((d) => toPriceChange(d.id, d.data())).sort(compareChanges);
  }

  /** Price changes since a day (all of them with null), newest first. */
  async historySince(start: Date | null): Promise<readonly PriceChange[]> {
    const { db, collection, getDocs, query, where, orderBy, limit, Timestamp } =
      await this.firestore.load();
    const base = collection(db, PRICE_HISTORY_COLLECTION);
    const snap = await getDocs(
      start
        ? query(
            base,
            where('at', '>=', Timestamp.fromDate(start)),
            orderBy('at', 'desc'),
            limit(HISTORY_LIMIT),
          )
        : query(base, orderBy('at', 'desc'), limit(HISTORY_LIMIT)),
    );
    return snap.docs.map((d) => toPriceChange(d.id, d.data()));
  }

  /** The brands one item comes in, chosen where the item is shown (no form to open). */
  async setBrands(id: string, brands: readonly string[]): Promise<void> {
    const { db, doc, updateDoc, serverTimestamp } = await this.firestore.load();
    await updateDoc(doc(db, PRODUCE_COLLECTION, id), {
      brands: cleanBrands(brands),
      updatedAt: serverTimestamp(),
      updatedBy: this.auth.currentUser?.uid ?? null,
    });
  }

  /**
   * Takes the note out of the names it was typed in ("Lettuce Iceberg (California)") into its
   * own field. The item reads the same everywhere; the price list shows the note apart.
   */
  async moveNotes(moves: readonly { id: string; name: string; note: string }[]): Promise<void> {
    if (!moves.length) return;
    const { db, doc, writeBatch, serverTimestamp } = await this.firestore.load();
    const uid = this.auth.currentUser?.uid ?? null;
    for (let i = 0; i < moves.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      for (const { id, name, note } of moves.slice(i, i + BATCH_LIMIT)) {
        batch.update(doc(db, PRODUCE_COLLECTION, id), {
          name: name.trim().slice(0, PRODUCE_MAX.name),
          note: note.trim().slice(0, PRODUCE_MAX.note),
          updatedAt: serverTimestamp(),
          updatedBy: uid,
        });
      }
      await batch.commit();
    }
  }

  /** Gives several items their QuickBooks code (upper case, like the form saves it). */
  async setCodes(items: readonly { readonly id: string; readonly code: string }[]): Promise<void> {
    if (!items.length) return;
    const { db, doc, writeBatch, serverTimestamp } = await this.firestore.load();
    const uid = this.auth.currentUser?.uid ?? null;
    for (let i = 0; i < items.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      for (const { id, code } of items.slice(i, i + BATCH_LIMIT)) {
        batch.update(doc(db, PRODUCE_COLLECTION, id), {
          code: code.trim().toUpperCase().slice(0, PRODUCE_MAX.code),
          updatedAt: serverTimestamp(),
          updatedBy: uid,
        });
      }
      await batch.commit();
    }
  }

  /**
   * Pairs items with a USDA line (`key`) and unpairs others (`key` null), all at once. An item
   * has one line; a line can have several items (Lime 200 ct and Lime 200/230 ct).
   */
  async setUsdaKey(ids: readonly string[], key: string | null): Promise<void> {
    if (!ids.length) return;
    const { db, doc, writeBatch, serverTimestamp } = await this.firestore.load();
    const uid = this.auth.currentUser?.uid ?? null;
    for (let i = 0; i < ids.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      for (const id of ids.slice(i, i + BATCH_LIMIT)) {
        batch.update(doc(db, PRODUCE_COLLECTION, id), {
          usdaKey: key,
          updatedAt: serverTimestamp(),
          updatedBy: uid,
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

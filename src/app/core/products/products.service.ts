import { DestroyRef, Service, type WritableSignal, inject, signal } from '@angular/core';
import { onAuthStateChanged } from 'firebase/auth';
import { FIREBASE_AUTH } from '../firebase/firebase.providers';
import { FirestoreLoader } from '../firebase/firestore.loader';
import { StorageLoader } from '../firebase/storage.loader';
import { photoThumb } from './photo';
import type { SizeKind } from './size';
import {
  PRODUCTS_COLLECTION,
  type Product,
  type ProductData,
  type ProductPhoto,
  compareRefs,
  normalizeProduct,
  normalizeUpc,
  toProduct,
} from './product';

/** What to do with the photo when saving: keep it, replace it with a new file, or remove it. */
export type PhotoChange = { kind: 'keep' } | { kind: 'replace'; file: Blob } | { kind: 'remove' };

/** How long the shared listener stays open after the last page that uses it closes. */
const KEEP_ALIVE_MS = 5 * 60_000;

interface LiveCatalog {
  /** Who opened it; a different user (or none) closes it. */
  readonly uid: string | undefined;
  readonly products: WritableSignal<readonly Product[] | undefined>;
  readonly error: WritableSignal<boolean>;
  users: number;
  idle?: ReturnType<typeof setTimeout>;
  stop: (() => void) | null;
  closed: boolean;
}

/** The product catalog in Firestore, with photos in Storage. */
@Service()
export class ProductsService {
  private readonly auth = inject(FIREBASE_AUTH);
  private readonly firestore = inject(FirestoreLoader);
  private readonly storage = inject(StorageLoader);

  /**
   * One live listener shared by every page that shows products (Products, Catalog, the estimate
   * form, Home). Firestore charges one read per product when a listener starts and then one per
   * changed product, so sharing it means moving between pages costs no new reads. It stays open
   * for a few minutes after the last page leaves, and closes at once on sign-out so nothing is
   * left in memory (there is no persistent cache on purpose, see the idle sign-out).
   */
  private live: LiveCatalog | null = null;

  constructor() {
    onAuthStateChanged(this.auth, (user) => {
      if (this.live && user?.uid !== this.live.uid) this.close(this.live);
    });
  }

  /** Live catalog, sorted by reference, while the calling component is alive. */
  watchAll(destroyRef = inject(DestroyRef)) {
    const live = (this.live ??= this.open());
    live.users++;
    clearTimeout(live.idle);
    destroyRef.onDestroy(() => {
      live.users--;
      if (live.users > 0 || live !== this.live) return;
      live.idle = setTimeout(() => this.close(live), KEEP_ALIVE_MS);
    });
    return { products: live.products.asReadonly(), error: live.error.asReadonly() };
  }

  private open(): LiveCatalog {
    const live: LiveCatalog = {
      uid: this.auth.currentUser?.uid,
      products: signal(undefined),
      error: signal(false),
      users: 0,
      stop: null,
      closed: false,
    };
    const fail = () => {
      live.error.set(true);
      // The next page to open tries again instead of reusing the failed listener.
      if (this.live === live) this.live = null;
      live.stop?.();
    };
    this.firestore.load().then(({ db, collection, onSnapshot }) => {
      if (live.closed) return;
      live.stop = onSnapshot(
        collection(db, PRODUCTS_COLLECTION),
        (snap) =>
          live.products.set(snap.docs.map((d) => toProduct(d.id, d.data())).sort(compareRefs)),
        fail,
      );
    }, fail);
    return live;
  }

  private close(live: LiveCatalog): void {
    live.closed = true;
    clearTimeout(live.idle);
    live.stop?.();
    if (this.live === live) this.live = null;
  }

  /** The loaded live catalog when there is one, else a one-time read of the collection. */
  private async current(): Promise<Product[]> {
    const loaded = this.live?.products();
    if (loaded && !this.live?.error()) return [...loaded];
    const { db, collection, getDocs } = await this.firestore.load();
    const snap = await getDocs(collection(db, PRODUCTS_COLLECTION));
    return snap.docs.map((d) => toProduct(d.id, d.data()));
  }

  async get(id: string): Promise<Product | null> {
    const { db, doc, getDoc } = await this.firestore.load();
    const snap = await getDoc(doc(db, PRODUCTS_COLLECTION, id));
    return snap.exists() ? toProduct(snap.id, snap.data()) : null;
  }

  /** Every product, once (not live). Uses the live catalog when a page already has it open. */
  list(): Promise<Product[]> {
    return this.current();
  }

  /** The photo thumbnails of some products, by id (products without one are left out). */
  async thumbs(ids: readonly string[]): Promise<Map<string, string>> {
    const { db, doc, getDoc } = await this.firestore.load();
    const unique = [...new Set(ids.filter(Boolean))];
    const snaps = await Promise.all(
      unique.map((id) => getDoc(doc(db, PRODUCTS_COLLECTION, id)).catch(() => null)),
    );
    const found = new Map<string, string>();
    for (const snap of snaps) {
      const thumb = snap?.exists() ? snap.data()['photoThumb'] : null;
      if (snap && typeof thumb === 'string' && thumb) found.set(snap.id, thumb);
    }
    return found;
  }

  /** Other products with the same reference and the same UPC, to warn before saving. */
  async duplicates(
    data: Pick<ProductData, 'ref' | 'upc'>,
    exceptId?: string,
  ): Promise<{ ref: Product | null; upc: Product | null }> {
    const others = (await this.current()).filter((p) => p.id !== exceptId);
    const ref = data.ref.trim().toLowerCase();
    const upc = normalizeUpc(data.upc);
    return {
      ref: (ref && others.find((p) => p.ref.trim().toLowerCase() === ref)) || null,
      upc: (upc && others.find((p) => normalizeUpc(p.upc) === upc)) || null,
    };
  }

  /** Creates or updates a product and applies the photo change. Returns the product id. */
  async save(
    id: string | undefined,
    data: ProductData,
    photo: PhotoChange,
    current?: ProductPhoto,
  ) {
    const { db, collection, doc, setDoc, updateDoc, serverTimestamp } = await this.firestore.load();
    const ref = id ? doc(db, PRODUCTS_COLLECTION, id) : doc(collection(db, PRODUCTS_COLLECTION));
    const uid = this.auth.currentUser?.uid ?? null;

    let next: ProductPhoto = {
      photoPath: current?.photoPath ?? '',
      photoUrl: current?.photoUrl ?? '',
      photoThumb: current?.photoThumb ?? '',
    };
    if (photo.kind === 'replace') next = await this.upload(ref.id, photo.file);
    if (photo.kind === 'remove') next = { photoPath: '', photoUrl: '', photoThumb: '' };

    const values = {
      ...normalizeProduct(data),
      ...next,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    };
    if (id) await updateDoc(ref, values);
    else await setDoc(ref, { ...values, createdAt: serverTimestamp(), createdBy: uid });

    // The old file goes only after the product points to the new one.
    if (photo.kind !== 'keep' && current?.photoPath && current.photoPath !== next.photoPath) {
      await this.deleteFile(current.photoPath);
    }
    return ref.id;
  }

  /** Gives several products their gross weight per case in pounds, in one write. */
  async setBoxWeights(items: readonly { readonly id: string; readonly lb: number }[]) {
    if (!items.length) return;
    const { db, doc, writeBatch, serverTimestamp } = await this.firestore.load();
    const batch = writeBatch(db);
    const uid = this.auth.currentUser?.uid ?? null;
    for (const { id, lb } of items) {
      batch.update(doc(db, PRODUCTS_COLLECTION, id), {
        boxWeight: lb,
        boxWeightUnit: 'lb',
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
    }
    await batch.commit();
  }

  /** Gives several products their QuickBooks code, in one write per 400 products. */
  async setCodes(items: readonly { readonly id: string; readonly code: string }[]) {
    if (!items.length) return;
    const { db, doc, writeBatch, serverTimestamp } = await this.firestore.load();
    const uid = this.auth.currentUser?.uid ?? null;
    for (let i = 0; i < items.length; i += 400) {
      const batch = writeBatch(db);
      for (const { id, code } of items.slice(i, i + 400)) {
        batch.update(doc(db, PRODUCTS_COLLECTION, id), {
          code: code.trim(),
          updatedAt: serverTimestamp(),
          updatedBy: uid,
        });
      }
      await batch.commit();
    }
  }

  /** Gives several products their category, in one write per 400 products. */
  async setCategories(items: readonly { readonly id: string; readonly category: string }[]) {
    if (!items.length) return;
    const { db, doc, writeBatch, serverTimestamp } = await this.firestore.load();
    const uid = this.auth.currentUser?.uid ?? null;
    for (let i = 0; i < items.length; i += 400) {
      const batch = writeBatch(db);
      for (const { id, category } of items.slice(i, i + 400)) {
        batch.update(doc(db, PRODUCTS_COLLECTION, id), {
          category,
          updatedAt: serverTimestamp(),
          updatedBy: uid,
        });
      }
      await batch.commit();
    }
  }

  /** Replaces the notes of several products in one write (the "UPC por confirmar" reminder). */
  async setNotes(items: readonly { readonly id: string; readonly notes: string }[]) {
    if (!items.length) return;
    const { db, doc, writeBatch, serverTimestamp } = await this.firestore.load();
    const uid = this.auth.currentUser?.uid ?? null;
    for (let i = 0; i < items.length; i += 400) {
      const batch = writeBatch(db);
      for (const { id, notes } of items.slice(i, i + 400)) {
        batch.update(doc(db, PRODUCTS_COLLECTION, id), {
          notes,
          updatedAt: serverTimestamp(),
          updatedBy: uid,
        });
      }
      await batch.commit();
    }
  }

  /** Gives several products their size as number + unit (or a measure kept as text), in one write. */
  async setSizes(
    items: readonly {
      readonly id: string;
      readonly size: string;
      readonly sizeValue: number;
      readonly sizeUnit: SizeKind;
    }[],
  ) {
    if (!items.length) return;
    const { db, doc, writeBatch, serverTimestamp } = await this.firestore.load();
    const uid = this.auth.currentUser?.uid ?? null;
    // A batch holds up to 500 writes.
    for (let i = 0; i < items.length; i += 400) {
      const batch = writeBatch(db);
      for (const { id, size, sizeValue, sizeUnit } of items.slice(i, i + 400)) {
        batch.update(doc(db, PRODUCTS_COLLECTION, id), {
          size,
          sizeValue,
          sizeUnit,
          updatedAt: serverTimestamp(),
          updatedBy: uid,
        });
      }
      await batch.commit();
    }
  }

  /** Administrators only (enforced by the rules). Removes the photo too. */
  async remove(product: Product): Promise<void> {
    const { db, doc, deleteDoc } = await this.firestore.load();
    await deleteDoc(doc(db, PRODUCTS_COLLECTION, product.id));
    if (product.photoPath) await this.deleteFile(product.photoPath);
  }

  private async upload(productId: string, file: Blob): Promise<ProductPhoto> {
    const { storage, ref, uploadBytes, getDownloadURL } = await this.storage.load();
    const ext = file.type === 'image/webp' ? 'webp' : file.type === 'image/png' ? 'png' : 'jpg';
    const path = `${PRODUCTS_COLLECTION}/${productId}/${crypto.randomUUID()}.${ext}`;
    const target = ref(storage, path);
    await uploadBytes(target, file, {
      contentType: file.type || 'image/jpeg',
      cacheControl: 'public, max-age=31536000, immutable',
    });
    const thumb = await photoThumb(file).catch(() => '');
    return { photoPath: path, photoUrl: await getDownloadURL(target), photoThumb: thumb };
  }

  /** A file that is already gone is not an error. */
  private async deleteFile(path: string): Promise<void> {
    const { storage, ref, deleteObject } = await this.storage.load();
    await deleteObject(ref(storage, path)).catch((e: { code?: string }) => {
      if (e?.code !== 'storage/object-not-found') throw e;
    });
  }
}

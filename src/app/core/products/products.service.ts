import { DestroyRef, Service, inject } from '@angular/core';
import { FIREBASE_AUTH } from '../firebase/firebase.providers';
import { FirestoreLoader } from '../firebase/firestore.loader';
import { SharedListener } from '../firebase/shared-listener';
import { StorageLoader } from '../firebase/storage.loader';
import { photoThumb } from './photo';
import type { SizeKind } from './size';
import {
  PRODUCTS_COLLECTION,
  EXTRA_PHOTOS,
  EXTRA_PHOTO_FIELDS,
  type ExtraPhoto,
  type Product,
  type ProductData,
  type ProductExtraPhotos,
  type ProductPhoto,
  compareRefs,
  normalizeProduct,
  normalizeUpc,
  toProduct,
} from './product';

/** What to do with the photo when saving: keep it, replace it with a new file, or remove it. */
export type PhotoChange = { kind: 'keep' } | { kind: 'replace'; file: Blob } | { kind: 'remove' };

/** Changes to the extra photos (back, case) that only the website shows; absent = keep. */
export type ExtraPhotoChanges = Partial<Record<ExtraPhoto, PhotoChange>>;

/** The product catalog in Firestore, with photos in Storage. */
@Service()
export class ProductsService {
  private readonly auth = inject(FIREBASE_AUTH);
  private readonly firestore = inject(FirestoreLoader);
  private readonly storage = inject(StorageLoader);

  /**
   * One live listener shared by every page that shows products (Products, Catalog, the estimate
   * form, Home, the Website badge), so moving between pages costs no new reads.
   */
  private readonly live = new SharedListener<readonly Product[]>(
    this.auth,
    this.firestore,
    ({ db, collection, onSnapshot }, next, fail) =>
      onSnapshot(
        collection(db, PRODUCTS_COLLECTION),
        (snap) => next(snap.docs.map((d) => toProduct(d.id, d.data())).sort(compareRefs)),
        fail,
      ),
  );

  /** Live catalog, sorted by reference, while the calling component is alive. */
  watchAll(destroyRef = inject(DestroyRef)) {
    const { value, error } = this.live.watch(destroyRef);
    return { products: value, error };
  }

  /** The loaded live catalog when there is one, else a one-time read of the collection. */
  private async current(): Promise<Product[]> {
    const loaded = this.live.current();
    if (loaded) return [...loaded];
    const { db, collection, getDocs } = await this.firestore.load();
    const snap = await getDocs(collection(db, PRODUCTS_COLLECTION));
    return snap.docs.map((d) => toProduct(d.id, d.data()));
  }

  /** One product: from the live catalog when a page has it open, else one read. */
  async get(id: string): Promise<Product | null> {
    const loaded = this.live.current()?.find((p) => p.id === id);
    if (loaded) return loaded;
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
    const unique = [...new Set(ids.filter(Boolean))];
    const loaded = this.live.current();
    if (loaded) {
      const wanted = new Set(unique);
      return new Map(
        loaded.filter((p) => wanted.has(p.id) && p.photoThumb).map((p) => [p.id, p.photoThumb]),
      );
    }
    const { db, doc, getDoc } = await this.firestore.load();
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
    current?: ProductPhoto & Partial<ProductExtraPhotos>,
    extras: ExtraPhotoChanges = {},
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

    // The extra photos: only the ones that change are written; no thumbnail (only the web uses them).
    const extraValues: Partial<Record<keyof ProductExtraPhotos, string>> = {};
    const oldExtraPaths: string[] = [];
    for (const which of EXTRA_PHOTOS) {
      const change = extras[which];
      if (!change || change.kind === 'keep') continue;
      const fields = EXTRA_PHOTO_FIELDS[which];
      const old = current?.[fields.path] ?? '';
      let path = '';
      let url = '';
      if (change.kind === 'replace') ({ path, url } = await this.uploadFile(ref.id, change.file));
      extraValues[fields.path] = path;
      extraValues[fields.url] = url;
      if (old && old !== path) oldExtraPaths.push(old);
    }

    const values = {
      ...normalizeProduct(data),
      ...next,
      ...extraValues,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    };
    if (id) await updateDoc(ref, values);
    else await setDoc(ref, { ...values, createdAt: serverTimestamp(), createdBy: uid });

    // The old file goes only after the product points to the new one.
    if (photo.kind !== 'keep' && current?.photoPath && current.photoPath !== next.photoPath) {
      await this.deleteFile(current.photoPath);
    }
    for (const old of oldExtraPaths) await this.deleteFile(old);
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

  /** Fills the web page descriptions (ES/EN) of several products in one write. */
  async setWebDescriptions(
    items: readonly { readonly id: string; readonly es: string; readonly en: string }[],
  ) {
    if (!items.length) return;
    const { db, doc, writeBatch, serverTimestamp } = await this.firestore.load();
    const uid = this.auth.currentUser?.uid ?? null;
    for (let i = 0; i < items.length; i += 400) {
      const batch = writeBatch(db);
      for (const { id, es, en } of items.slice(i, i + 400)) {
        batch.update(doc(db, PRODUCTS_COLLECTION, id), {
          webDescriptionEs: es,
          webDescriptionEn: en,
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
    for (const path of [product.photoPath, product.photoBackPath, product.photoCasePath]) {
      if (path) await this.deleteFile(path);
    }
  }

  private async upload(productId: string, file: Blob): Promise<ProductPhoto> {
    const { path, url } = await this.uploadFile(productId, file);
    const thumb = await photoThumb(file).catch(() => '');
    return { photoPath: path, photoUrl: url, photoThumb: thumb };
  }

  private async uploadFile(productId: string, file: Blob): Promise<{ path: string; url: string }> {
    const { storage, ref, uploadBytes, getDownloadURL } = await this.storage.load();
    const ext = file.type === 'image/webp' ? 'webp' : file.type === 'image/png' ? 'png' : 'jpg';
    const path = `${PRODUCTS_COLLECTION}/${productId}/${crypto.randomUUID()}.${ext}`;
    const target = ref(storage, path);
    await uploadBytes(target, file, {
      contentType: file.type || 'image/jpeg',
      cacheControl: 'public, max-age=31536000, immutable',
    });
    return { path, url: await getDownloadURL(target) };
  }

  /** A file that is already gone is not an error. */
  private async deleteFile(path: string): Promise<void> {
    const { storage, ref, deleteObject } = await this.storage.load();
    await deleteObject(ref(storage, path)).catch((e: { code?: string }) => {
      if (e?.code !== 'storage/object-not-found') throw e;
    });
  }
}

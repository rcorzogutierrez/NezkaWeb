import { DestroyRef, Service, type Signal, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { FIREBASE_AUTH } from '../firebase/firebase.providers';
import { FirestoreLoader } from '../firebase/firestore.loader';
import { SharedListener } from '../firebase/shared-listener';
import { MAX_PRICE } from './product';

/**
 * Collection `productCosts/{productId}`: what Elpidio pays per box. Kept apart from `products`,
 * which every active user (and the catalog, invoices and website) reads, so only administrators
 * can see it (`firestore.rules` checks the same). Nothing customer-facing reads it.
 */
export const PRODUCT_COSTS_COLLECTION = 'productCosts';

/** Cost per box by product id; a product without a cost is not in the map. */
export type ProductCosts = ReadonlyMap<string, number>;

/** What non-administrators get: never loaded, so no cost is ever drawn. */
const NONE: Signal<ProductCosts | undefined> = signal(undefined).asReadonly();

function readCost(data: Record<string, unknown>): number | null {
  const value = data['costPerBox'];
  return typeof value === 'number' && value > 0 && value < MAX_PRICE ? value : null;
}

/** Private product costs. Every method does nothing (and reads nothing) for non-administrators. */
@Service()
export class ProductCostsService {
  private readonly auth = inject(FIREBASE_AUTH);
  private readonly firestore = inject(FirestoreLoader);
  private readonly isAdmin = inject(AuthService).isAdmin;

  /** One listener for the products list and the form; opened only for an administrator. */
  private readonly live = new SharedListener<ProductCosts>(
    this.auth,
    this.firestore,
    ({ db, collection, onSnapshot }, next, fail) =>
      onSnapshot(
        collection(db, PRODUCT_COSTS_COLLECTION),
        (snap) => {
          const costs = new Map<string, number>();
          for (const d of snap.docs) {
            const cost = readCost(d.data());
            if (cost !== null) costs.set(d.id, cost);
          }
          next(costs);
        },
        fail,
      ),
  );

  /** Live costs while the calling component is alive; always undefined for non-administrators. */
  watchAll(destroyRef = inject(DestroyRef)): Signal<ProductCosts | undefined> {
    return this.isAdmin() ? this.live.watch(destroyRef).value : NONE;
  }

  /** The cost of one product (0 when it has none): from the open listener, else one read. */
  async get(productId: string): Promise<number> {
    if (!this.isAdmin()) return 0;
    const loaded = this.live.current();
    if (loaded) return loaded.get(productId) ?? 0;
    const { db, doc, getDoc } = await this.firestore.load();
    const snap = await getDoc(doc(db, PRODUCT_COSTS_COLLECTION, productId));
    return (snap.exists() && readCost(snap.data())) || 0;
  }

  /** Saves the cost of a product; 0 removes it. */
  async set(productId: string, costPerBox: number): Promise<void> {
    if (!this.isAdmin()) return;
    const { db, doc, setDoc, deleteDoc, serverTimestamp } = await this.firestore.load();
    const ref = doc(db, PRODUCT_COSTS_COLLECTION, productId);
    if (costPerBox > 0) {
      await setDoc(ref, {
        costPerBox: Math.round(costPerBox * 100) / 100,
        updatedAt: serverTimestamp(),
        updatedBy: this.auth.currentUser?.uid ?? null,
      });
    } else {
      await deleteDoc(ref);
    }
  }
}

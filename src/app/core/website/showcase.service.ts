import { Service, inject } from '@angular/core';
import { FirestoreLoader } from '../firebase/firestore.loader';
import {
  type Showcase,
  type ShowcaseItem,
  SHOWCASE_COLLECTION,
  SHOWCASE_ID,
  toShowcase,
} from './showcase';

/** The public showcase that the website reads (`public/nezka`). Only administrators publish. */
@Service()
export class ShowcaseService {
  private readonly firestore = inject(FirestoreLoader);

  /** What the website shows now, or null when nothing was ever published. */
  async get(): Promise<Showcase | null> {
    const { db, doc, getDoc } = await this.firestore.load();
    const snap = await getDoc(doc(db, SHOWCASE_COLLECTION, SHOWCASE_ID));
    return snap.exists() ? toShowcase(snap.data()) : null;
  }

  /** Replaces the whole showcase. The website picks it up at once and on its next daily build. */
  async publish(items: readonly ShowcaseItem[], showPrices: boolean): Promise<void> {
    const { db, doc, setDoc, serverTimestamp } = await this.firestore.load();
    await setDoc(doc(db, SHOWCASE_COLLECTION, SHOWCASE_ID), {
      items: items.map((i) => ({ ...i })),
      showPrices,
      publishedAt: serverTimestamp(),
    });
  }
}

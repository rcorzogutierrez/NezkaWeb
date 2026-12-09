import { DestroyRef, Service, inject, signal } from '@angular/core';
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

  /**
   * What the website shows, live while the calling component is alive: `undefined` while
   * loading, `null` when nothing was ever published. One small document, so one read when it
   * starts and one per publication; Firestore shares the listener between callers.
   */
  watch(destroyRef = inject(DestroyRef)) {
    const showcase = signal<Showcase | null | undefined>(undefined);
    const error = signal(false);
    let stop: (() => void) | null = null;
    let closed = false;
    destroyRef.onDestroy(() => {
      closed = true;
      stop?.();
    });
    const fail = () => {
      error.set(true);
      stop?.();
    };
    this.firestore.load().then(({ db, doc, onSnapshot }) => {
      if (closed) return;
      stop = onSnapshot(
        doc(db, SHOWCASE_COLLECTION, SHOWCASE_ID),
        (snap) => {
          error.set(false);
          showcase.set(
            snap.exists() ? toShowcase(snap.data({ serverTimestamps: 'estimate' })) : null,
          );
        },
        fail,
      );
    }, fail);
    return { showcase: showcase.asReadonly(), error: error.asReadonly() };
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

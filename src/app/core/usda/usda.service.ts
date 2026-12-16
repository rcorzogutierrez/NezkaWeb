import { Service, inject } from '@angular/core';
import { FirestoreLoader } from '../firebase/firestore.loader';
import { USDA_COLLECTION, USDA_REPORTS, type UsdaMarket, latestSync, toMarket } from './usda';

/** Where the browser keeps the last prices it read. */
export const USDA_CACHE_KEY = 'nezka.usdaMarket';

interface Cached {
  readonly savedAt: number;
  readonly market: UsdaMarket;
}

/**
 * The USDA Miami prices: two documents, written twice a business day by the GitHub Action. The
 * browser keeps them (localStorage) and reads Firestore again only after a newer download may
 * exist, so a device costs at most a few reads a day, however often the page is opened.
 */
@Service()
export class UsdaService {
  private readonly firestore = inject(FirestoreLoader);
  private pending: Promise<UsdaMarket> | null = null;

  /** `fresh` skips the kept copy (the "Actualizar" button). */
  market(fresh = false): Promise<UsdaMarket> {
    const stored = this.fromStorage();
    if (!fresh && stored && stored.savedAt >= latestSync(Date.now())) {
      return Promise.resolve(stored.market);
    }
    this.pending ??= this.read().then(
      (market) => {
        this.pending = null;
        // An empty answer is not kept: the first download may come any minute.
        if (market.lines.length) this.toStorage({ savedAt: Date.now(), market });
        return market;
      },
      (e: unknown) => {
        this.pending = null;
        // Offline or failing: the last prices read are better than nothing.
        if (stored) return stored.market;
        throw e;
      },
    );
    return this.pending;
  }

  private async read(): Promise<UsdaMarket> {
    const { db, doc, getDoc } = await this.firestore.load();
    const snaps = await Promise.all(USDA_REPORTS.map((id) => getDoc(doc(db, USDA_COLLECTION, id))));
    return toMarket(snaps.map((s) => (s.exists() ? s.data() : undefined)));
  }

  private fromStorage(): Cached | null {
    try {
      const raw = localStorage.getItem(USDA_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<Cached>;
      return typeof parsed.savedAt === 'number' &&
        Array.isArray(parsed.market?.lines) &&
        parsed.market.lines.length > 0
        ? (parsed as Cached)
        : null;
    } catch {
      return null;
    }
  }

  private toStorage(value: Cached): void {
    try {
      localStorage.setItem(USDA_CACHE_KEY, JSON.stringify(value));
    } catch {
      // Storage full or blocked: the page still works, it just reads again next time.
    }
  }
}

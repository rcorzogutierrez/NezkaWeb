import { Service, inject } from '@angular/core';
import { FirestoreLoader } from '../firebase/firestore.loader';
import { USDA_COLLECTION, USDA_REPORTS, type UsdaMarket, toMarket } from './usda';

/** The USDA Miami prices: two documents, read once per visit to the app. */
@Service()
export class UsdaService {
  private readonly firestore = inject(FirestoreLoader);
  private cached: Promise<UsdaMarket> | null = null;

  /** The prices change once a day, so the first read is kept until the app reloads. */
  market(): Promise<UsdaMarket> {
    this.cached ??= this.read().catch((e: unknown) => {
      this.cached = null;
      throw e;
    });
    return this.cached;
  }

  private async read(): Promise<UsdaMarket> {
    const { db, doc, getDoc } = await this.firestore.load();
    const snaps = await Promise.all(USDA_REPORTS.map((id) => getDoc(doc(db, USDA_COLLECTION, id))));
    return toMarket(snaps.map((s) => (s.exists() ? s.data() : undefined)));
  }
}

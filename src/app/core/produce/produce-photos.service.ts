import { Service, inject } from '@angular/core';
import { PREPARE_PRODUCE_PHOTO } from './produce-photos';
import { ProduceService } from './produce.service';

/** What came of adding a few picked pictures to an item. */
export interface AddPhotosResult {
  /** Ids of the photos now kept, the ones already there included (to mark them to send). */
  readonly ids: readonly string[];
  readonly added: number;
  readonly duplicates: number;
  readonly full: boolean;
  readonly failed: boolean;
}

/** Adds picked pictures to a produce item: made small here, kept once, shared with everyone. */
@Service()
export class ProducePhotos {
  private readonly produce = inject(ProduceService);
  private readonly prepare = inject(PREPARE_PRODUCE_PHOTO);

  async add(produceId: string, files: readonly File[]): Promise<AddPhotosResult> {
    const ids: string[] = [];
    let added = 0;
    let duplicates = 0;
    let full = false;
    let failed = false;
    for (const file of files) {
      try {
        const ready = await this.prepare(file);
        const { outcome, id } = await this.produce.addPhoto(produceId, ready);
        if (outcome === 'full') {
          full = true;
          break;
        }
        if (outcome === 'duplicate') duplicates++;
        else added++;
        if (id && !ids.includes(id)) ids.push(id);
      } catch {
        failed = true;
      }
    }
    return { ids, added, duplicates, full, failed };
  }
}

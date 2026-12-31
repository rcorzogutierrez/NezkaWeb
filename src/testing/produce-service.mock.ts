import {
  type AddPhotoOutcome,
  PRODUCE_PHOTOS_MAX,
  type PreparedPhoto,
} from '../app/core/produce/produce-photos';
import { signal } from '@angular/core';
import { vi } from 'vitest';
import type { PriceChange } from '../app/core/produce/price-history';
import type { Produce, ProduceData } from '../app/core/produce/produce';
import { type ProduceChange, ProduceService } from '../app/core/produce/produce.service';

export function testProduce(overrides: Partial<Produce> = {}): Produce {
  return {
    id: 'leek',
    code: '',
    name: 'Leek',
    unit: 'case',
    note: '',
    internalNote: '',
    brands: [],
    palletBase: null,
    brandBases: {},
    brandNotes: {},
    category: 'vegetables',
    price: 33,
    active: true,
    priceUpdatedAt: null,
    ...overrides,
  };
}

export function testPriceChange(overrides: Partial<PriceChange> = {}): PriceChange {
  return {
    id: 'h1',
    produceId: 'leek',
    name: 'Leek',
    unit: 'case',
    category: 'vegetables',
    before: 30,
    after: 33,
    at: null,
    by: 'ana',
    byName: 'Ana',
    ...overrides,
  };
}

/** ProduceService without Firebase: a fixed list and spies. */
export function createProduceServiceMock(
  list: readonly Produce[] = [],
  history: readonly PriceChange[] = [],
) {
  const items = signal<readonly Produce[] | undefined>(list);
  let photoIds = 0;
  return {
    items,
    watchAll: vi.fn(() => ({ items: items.asReadonly(), error: signal(false).asReadonly() })),
    get: vi.fn(async (id: string) => items()?.find((p) => p.id === id) ?? null),
    setCodes: vi.fn(async (codes: readonly { id: string; code: string }[]) => void codes),
    setBrands: vi.fn(async (id: string, brands: readonly string[]) => {
      items.update((list) => list?.map((p) => (p.id === id ? { ...p, brands: [...brands] } : p)));
    }),
    moveNotes: vi.fn(
      async (moves: readonly { id: string; name: string; note: string }[]) => void moves,
    ),
    save: vi.fn(
      async (...args: [string | undefined, ProduceData, Produce?]) => args[0] ?? 'new-id',
    ),
    saveChanges: vi.fn<
      (changes: readonly ProduceChange[], current: readonly Produce[]) => Promise<void>
    >(async () => undefined),
    seed: vi.fn<(items: readonly ProduceData[]) => Promise<void>>(async () => undefined),
    remove: vi.fn(async () => undefined),
    setUsdaKey: vi.fn<(ids: readonly string[], key: string | null) => Promise<void>>(
      async () => undefined,
    ),
    historyOf: vi.fn(async (id: string) => history.filter((c) => c.produceId === id)),
    historySince: vi.fn<(start: Date | null) => Promise<readonly PriceChange[]>>(
      async () => history,
    ),
    addPhoto: vi.fn(async (produceId: string, photo: PreparedPhoto) => {
      const item = items()?.find((p) => p.id === produceId);
      const photos = item?.photos ?? [];
      const same = photos.find((p) => p.hash === photo.hash);
      if (same) return { outcome: 'duplicate' as AddPhotoOutcome, id: same.id };
      if (photos.length >= PRODUCE_PHOTOS_MAX) return { outcome: 'full' as AddPhotoOutcome };
      const id = `photo-${++photoIds}`;
      items.update((list) =>
        list?.map((p) =>
          p.id === produceId
            ? { ...p, photos: [...photos, { id, hash: photo.hash, thumb: photo.thumb }] }
            : p,
        ),
      );
      return { outcome: 'added' as AddPhotoOutcome, id };
    }),
    removePhoto: vi.fn(async (produceId: string, photoId: string) => {
      items.update((list) =>
        list?.map((p) =>
          p.id === produceId
            ? { ...p, photos: (p.photos ?? []).filter((x) => x.id !== photoId) }
            : p,
        ),
      );
    }),
    photoBlob: vi.fn(async (photoId: string) => new Blob([photoId], { type: 'image/jpeg' })),
  };
}

export type ProduceServiceMock = ReturnType<typeof createProduceServiceMock>;

export function provideProduceServiceMock(mock: ProduceServiceMock) {
  return { provide: ProduceService, useValue: mock };
}

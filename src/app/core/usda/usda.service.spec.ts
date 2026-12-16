import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { FirestoreLoader } from '../firebase/firestore.loader';
import { USDA_CACHE_KEY, UsdaService } from './usda.service';

describe('UsdaService', () => {
  const doc = {
    dates: ['2026-12-16'],
    lines: [{ key: 'a', commodity: 'Bananas', group: 'fruits', lo: [16], hi: [19] }],
  };
  let getDoc: ReturnType<typeof vi.fn>;

  function service(): UsdaService {
    getDoc = vi.fn(async () => ({ exists: () => true, data: () => doc }));
    TestBed.configureTestingModule({
      providers: [
        {
          provide: FirestoreLoader,
          useValue: { load: async () => ({ db: {}, doc: (..._: unknown[]) => _, getDoc }) },
        },
      ],
    });
    return TestBed.inject(UsdaService);
  }

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => vi.useRealTimers());

  it('reads Firestore once and keeps the prices until the next download', async () => {
    vi.setSystemTime(new Date('2026-12-16T18:00:00Z'));
    const usda = service();
    expect((await usda.market()).lines[0].commodity).toBe('Bananas');
    expect(getDoc).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem(USDA_CACHE_KEY)).toContain('Bananas');

    vi.setSystemTime(new Date('2026-12-16T20:00:00Z'));
    await usda.market();
    expect(getDoc).toHaveBeenCalledTimes(2);

    vi.setSystemTime(new Date('2026-12-16T22:00:00Z'));
    await usda.market();
    expect(getDoc).toHaveBeenCalledTimes(4);
  });

  it('does not keep an empty answer, and "Actualizar" skips the kept copy', async () => {
    vi.setSystemTime(new Date('2026-12-16T18:00:00Z'));
    const usda = service();
    getDoc.mockResolvedValue({ exists: () => false, data: () => undefined });
    expect((await usda.market()).lines).toEqual([]);
    expect(localStorage.getItem(USDA_CACHE_KEY)).toBeNull();

    getDoc.mockResolvedValue({ exists: () => true, data: () => doc });
    await usda.market();
    expect(getDoc).toHaveBeenCalledTimes(4);
    await usda.market(true);
    expect(getDoc).toHaveBeenCalledTimes(6);
  });

  it('falls back to the kept prices when Firestore fails', async () => {
    vi.setSystemTime(new Date('2026-12-16T18:00:00Z'));
    localStorage.setItem(
      USDA_CACHE_KEY,
      JSON.stringify({
        savedAt: 0,
        market: { dates: [], reportDate: null, lines: [{ key: 'x' }] },
      }),
    );
    const usda = service();
    getDoc.mockRejectedValue(new Error('offline'));
    expect((await usda.market()).lines).toEqual([{ key: 'x' }]);
  });
});

import { type DestroyRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { User } from 'firebase/auth';
import { FIREBASE_AUTH } from '../firebase/firebase.providers';
import { FirestoreLoader } from '../firebase/firestore.loader';
import { StorageLoader } from '../firebase/storage.loader';
import { ProductsService } from './products.service';

/** A DestroyRef the test can fire, like a page that closes. */
function page() {
  const hooks: (() => void)[] = [];
  const ref = { onDestroy: (fn: () => void) => (hooks.push(fn), () => undefined) } as DestroyRef;
  return { ref, close: () => hooks.forEach((fn) => fn()) };
}

describe('ProductsService shared live catalog', () => {
  let emitUser: (user: User | null) => void;
  let emitSnap: (snap: unknown) => void;
  const unsubscribe = vi.fn();
  const onSnapshot = vi.fn((_q: unknown, next: (snap: unknown) => void) => {
    emitSnap = next;
    return unsubscribe;
  });
  const getDocs = vi.fn(async () => ({ docs: [] }));
  const fakeAuth = {
    currentUser: { uid: 'ana' },
    onAuthStateChanged: (next: (user: User | null) => void) => {
      emitUser = next;
      return () => undefined;
    },
  };
  const docs = (...ids: string[]) => ({
    docs: ids.map((id, i) => ({
      id,
      data: () => ({
        ref: String(i + 1),
        description: id,
        photoThumb: id === 'mango' ? 'thumb-mango' : '',
      }),
    })),
  });

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [
        { provide: FIREBASE_AUTH, useValue: fakeAuth },
        { provide: StorageLoader, useValue: {} },
        {
          provide: FirestoreLoader,
          useValue: {
            load: async () => ({ db: {}, collection: () => ({}), onSnapshot, getDocs }),
          },
        },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('opens one listener for every page and reuses what it already read', async () => {
    const service = TestBed.inject(ProductsService);
    const a = page();
    const b = page();
    const first = service.watchAll(a.ref);
    await vi.waitFor(() => expect(onSnapshot).toHaveBeenCalledTimes(1));
    emitSnap(docs('mango', 'guava'));
    const second = service.watchAll(b.ref);
    expect(onSnapshot).toHaveBeenCalledTimes(1);
    expect(second.products()?.map((p) => p.id)).toEqual(['mango', 'guava']);
    expect(first.products()).toBe(second.products());

    // list() and the duplicate check use it too: no extra reads.
    expect((await service.list()).map((p) => p.id)).toEqual(['mango', 'guava']);
    expect((await service.duplicates({ ref: '2', upc: '' })).ref?.id).toBe('guava');
    // So do one product and the PDF thumbnails.
    expect((await service.get('guava'))?.description).toBe('guava');
    expect(await service.thumbs(['mango', 'guava'])).toEqual(new Map([['mango', 'thumb-mango']]));
    expect(getDocs).not.toHaveBeenCalled();
  });

  it('closes a few minutes after the last page leaves', async () => {
    const service = TestBed.inject(ProductsService);
    const a = page();
    service.watchAll(a.ref);
    await vi.waitFor(() => expect(onSnapshot).toHaveBeenCalledTimes(1));
    a.close();
    vi.advanceTimersByTime(60_000);
    expect(unsubscribe).not.toHaveBeenCalled();
    // A page that opens in between keeps it.
    const b = page();
    service.watchAll(b.ref);
    vi.advanceTimersByTime(10 * 60_000);
    expect(unsubscribe).not.toHaveBeenCalled();
    b.close();
    vi.advanceTimersByTime(5 * 60_000);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('closes at once on sign-out and starts fresh for the next session', async () => {
    const service = TestBed.inject(ProductsService);
    service.watchAll(page().ref);
    await vi.waitFor(() => expect(onSnapshot).toHaveBeenCalledTimes(1));
    emitSnap(docs('mango'));
    emitUser(null);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    const next = service.watchAll(page().ref);
    expect(next.products()).toBeUndefined();
    await vi.waitFor(() => expect(onSnapshot).toHaveBeenCalledTimes(2));
  });
});

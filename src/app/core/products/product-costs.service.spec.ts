import { type DestroyRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  createAuthServiceMock,
  provideAuthServiceMock,
  testUser,
} from '../../../testing/auth-service.mock';
import { FIREBASE_AUTH } from '../firebase/firebase.providers';
import { FirestoreLoader } from '../firebase/firestore.loader';
import { ProductCostsService } from './product-costs.service';

const destroyRef = { onDestroy: () => () => undefined } as unknown as DestroyRef;

describe('ProductCostsService', () => {
  let emitSnap: (snap: unknown) => void;
  const onSnapshot = vi.fn((_q: unknown, next: (snap: unknown) => void) => {
    emitSnap = next;
    return () => undefined;
  });
  const getDoc = vi.fn(async () => ({ exists: () => true, data: () => ({ costPerBox: 9.5 }) }));
  const setDoc = vi.fn(async () => undefined);
  const deleteDoc = vi.fn(async () => undefined);
  const load = vi.fn(async () => ({
    db: {},
    collection: (_db: unknown, name: string) => ({ name }),
    doc: (_db: unknown, name: string, id: string) => ({ path: `${name}/${id}` }),
    onSnapshot,
    getDoc,
    setDoc,
    deleteDoc,
    serverTimestamp: () => 'now',
  }));

  function setup(role: 'admin' | 'user') {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: FIREBASE_AUTH,
          useValue: { currentUser: { uid: 'ana' }, onAuthStateChanged: () => () => undefined },
        },
        { provide: FirestoreLoader, useValue: { load } },
        provideAuthServiceMock(createAuthServiceMock(testUser({ role }))),
      ],
    });
    return TestBed.inject(ProductCostsService);
  }

  it('reads and writes nothing for someone who is not an administrator', async () => {
    const costs = setup('user');
    expect(costs.watchAll(destroyRef)()).toBeUndefined();
    expect(await costs.get('p1')).toBe(0);
    await costs.set('p1', 12);
    expect(load).not.toHaveBeenCalled();
  });

  it('gives administrators the live costs by product id', async () => {
    const costs = setup('admin');
    const live = costs.watchAll(destroyRef);
    await vi.waitFor(() => expect(onSnapshot).toHaveBeenCalled());
    emitSnap({
      docs: [
        { id: 'p1', data: () => ({ costPerBox: 12.4 }) },
        { id: 'p2', data: () => ({ costPerBox: 'bad' }) },
      ],
    });
    expect([...live()!]).toEqual([['p1', 12.4]]);
    expect(await costs.get('p1')).toBe(12.4);
    expect(await costs.get('p2')).toBe(0);
    expect(getDoc).not.toHaveBeenCalled();
  });

  it('reads one cost when no list is open', async () => {
    const costs = setup('admin');
    expect(await costs.get('p9')).toBe(9.5);
  });

  it('saves a rounded cost, and 0 removes it', async () => {
    const costs = setup('admin');
    await costs.set('p1', 12.399);
    expect(setDoc).toHaveBeenCalledWith(
      { path: 'productCosts/p1' },
      { costPerBox: 12.4, updatedAt: 'now', updatedBy: 'ana' },
    );
    await costs.set('p1', 0);
    expect(deleteDoc).toHaveBeenCalledWith({ path: 'productCosts/p1' });
  });
});

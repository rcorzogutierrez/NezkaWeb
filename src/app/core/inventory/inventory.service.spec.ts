import { TestBed } from '@angular/core/testing';
import { createAuthServiceMock } from '../../../testing/auth-service.mock';
import { AuthService } from '../auth/auth.service';
import { FIREBASE_AUTH } from '../firebase/firebase.providers';
import { FirestoreLoader } from '../firebase/firestore.loader';
import { InventoryService } from './inventory.service';

interface Row {
  id: string;
  kind: string;
  entryId: string;
}

/** Fake movements, newest first; each query returns one page after `startAfter`. */
function fakeFirestore(rows: Row[]) {
  const reads: number[] = [];
  const kit = {
    db: {},
    collection: () => 'moves',
    orderBy: () => ({ type: 'orderBy' }),
    limit: (n: number) => ({ type: 'limit', n }),
    startAfter: (doc: { id: string }) => ({ type: 'startAfter', id: doc.id }),
    where: (_f: string, _op: string, value: string) => ({ type: 'where', value }),
    query: (_c: unknown, ...parts: { type: string; n?: number; id?: string; value?: string }[]) =>
      parts,
    getDocs: async (parts: { type: string; n?: number; id?: string; value?: string }[]) => {
      const where = parts.find((p) => p.type === 'where');
      let found = where ? rows.filter((r) => r.entryId === where.value) : rows;
      const after = parts.find((p) => p.type === 'startAfter');
      if (after) found = found.slice(found.findIndex((r) => r.id === after.id) + 1);
      const lim = parts.find((p) => p.type === 'limit');
      if (lim?.n) found = found.slice(0, lim.n);
      reads.push(found.length);
      return { docs: found.map((r) => ({ id: r.id, data: () => ({ ...r, qty: 1 }) })) };
    },
  };
  return { kit, reads };
}

function setup(rows: Row[]) {
  const fake = fakeFirestore(rows);
  TestBed.configureTestingModule({
    providers: [
      {
        provide: FIREBASE_AUTH,
        useValue: { currentUser: null, onAuthStateChanged: () => () => 0 },
      },
      { provide: AuthService, useValue: createAuthServiceMock() },
      { provide: FirestoreLoader, useValue: { load: async () => fake.kit } },
    ],
  });
  return { service: TestBed.inject(InventoryService), reads: fake.reads };
}

const moves = (n: number, kind: string, entry: string, from = 0): Row[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${entry}-${from + i}`, kind, entryId: entry }));

describe('InventoryService.lastReceipt', () => {
  it('reads one small page when the last entry is recent', async () => {
    const { service, reads } = setup([
      ...moves(3, 'out', 's1'),
      ...moves(4, 'in', 'e1'),
      ...moves(400, 'out', 's0'),
    ]);
    const last = await service.lastReceipt();
    expect(last.map((m) => m.id)).toEqual(['e1-0', 'e1-1', 'e1-2', 'e1-3']);
    expect(reads).toEqual([20, 4]);
  });

  it('keeps looking page by page and stops after 300 movements', async () => {
    const found = setup([...moves(45, 'out', 's1'), ...moves(2, 'in', 'e1')]);
    expect((await found.service.lastReceipt()).length).toBe(2);
    expect(found.reads).toEqual([20, 20, 7, 2]);

    TestBed.resetTestingModule();
    const none = setup([...moves(320, 'out', 's1'), ...moves(2, 'in', 'e1')]);
    expect(await none.service.lastReceipt()).toEqual([]);
    expect(none.reads.reduce((a, b) => a + b, 0)).toBe(300);
  });
});

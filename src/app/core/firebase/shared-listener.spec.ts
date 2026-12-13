import { type DestroyRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ClientsService } from '../clients/clients.service';
import { EstimatesService } from '../estimates/estimates.service';
import { InvoicesService } from '../invoices/invoices.service';
import { FIREBASE_AUTH } from './firebase.providers';
import { FirestoreLoader } from './firestore.loader';

/** A DestroyRef the test can fire, like a page that closes. */
function page() {
  const hooks: (() => void)[] = [];
  const ref = { onDestroy: (fn: () => void) => (hooks.push(fn), () => undefined) } as DestroyRef;
  return { ref, close: () => hooks.forEach((fn) => fn()) };
}

const snapOf = (rows: Record<string, unknown>[]) => ({
  docs: rows.map((r) => ({ id: String(r['id']), data: () => r })),
});

describe('Shared listeners for clients, estimates and invoices', () => {
  let emitSnap: (snap: unknown) => void;
  const onSnapshot = vi.fn((_q: unknown, next: (snap: unknown) => void) => {
    emitSnap = next;
    return () => undefined;
  });
  const getDocs = vi.fn(async () => snapOf([]));
  const fakeAuth = {
    currentUser: { uid: 'ana' },
    onAuthStateChanged: () => () => undefined,
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: FIREBASE_AUTH, useValue: fakeAuth },
        {
          provide: FirestoreLoader,
          useValue: { load: async () => ({ db: {}, collection: () => ({}), onSnapshot, getDocs }) },
        },
      ],
    });
  });

  afterEach(() => vi.clearAllMocks());

  it('opens one clients listener for every page and checks names without new reads', async () => {
    const service = TestBed.inject(ClientsService);
    const home = service.watchAll(page().ref);
    await vi.waitFor(() => expect(onSnapshot).toHaveBeenCalledTimes(1));
    emitSnap(snapOf([{ id: 'c1', name: 'Bodega Ñapa' }]));
    const list = service.watchAll(page().ref);
    expect(onSnapshot).toHaveBeenCalledTimes(1);
    expect(list.clients()).toBe(home.clients());

    expect(await service.nameTaken('bodega ñapa')).toBe(true);
    expect(await service.nameTaken('bodega ñapa', 'c1')).toBe(false);
    expect((await service.get('c1'))?.name).toBe('Bodega Ñapa');
    expect(getDocs).not.toHaveBeenCalled();
  });

  it('reads clients from the server when no page has them open', async () => {
    const service = TestBed.inject(ClientsService);
    expect(await service.nameTaken('Nadie')).toBe(false);
    expect(getDocs).toHaveBeenCalledTimes(1);
  });

  it('suggests the next estimate number from the live list, and asks the server on a retry', async () => {
    const service = TestBed.inject(EstimatesService);
    service.watchAll(page().ref);
    await vi.waitFor(() => expect(onSnapshot).toHaveBeenCalledTimes(1));
    emitSnap(snapOf([{ id: 'e1', number: 'PF-2026-1027', date: '2026-12-01', lines: [] }]));

    expect(await service.nextNumber(2026)).toBe('PF-2026-1028');
    expect(getDocs).not.toHaveBeenCalled();
    await service.nextNumber(2026, true);
    expect(getDocs).toHaveBeenCalledTimes(1);
  });

  it('takes the next invoice number from the live list', async () => {
    const service = TestBed.inject(InvoicesService);
    service.watchAll(page().ref);
    await vi.waitFor(() => expect(onSnapshot).toHaveBeenCalledTimes(1));
    emitSnap(snapOf([{ id: '121300', lines: [] }]));

    expect(await service.nextNumber()).toBe('121301');
    expect(getDocs).not.toHaveBeenCalled();
  });
});

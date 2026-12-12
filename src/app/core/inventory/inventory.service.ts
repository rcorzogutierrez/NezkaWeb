import { DestroyRef, Service, type WritableSignal, inject, signal } from '@angular/core';
import { onAuthStateChanged } from 'firebase/auth';
import type { DocumentReference, Transaction } from 'firebase/firestore';
import { AuthService } from '../auth/auth.service';
import { fold } from '../clients/client';
import { todayIso } from '../estimates/estimate';
import { FIREBASE_AUTH } from '../firebase/firebase.providers';
import { FirestoreLoader } from '../firebase/firestore.loader';
import type { Produce } from '../produce/produce';
import {
  type AdjustKind,
  type CountReason,
  IMPORTS_COLLECTION,
  INVENTORY_MAX,
  MOVES_COLLECTION,
  type Move,
  type MoveKind,
  QB_LINES_COLLECTION,
  QB_MAP_COLLECTION,
  STOCK_COLLECTION,
  type SalesImport,
  type Stock,
  compareMoves,
  roundQty,
  toMove,
  toSalesImport,
  toStock,
} from './inventory';
import { type ItemMap, type SalesLine, itemKey, reportSpan } from './qb-sales';

/** How long the shared listener stays open after the last page that uses it closes. */
const KEEP_ALIVE_MS = 5 * 60_000;
/**
 * Lines per transaction: each line writes a movement and its stock (and a sales line for
 * QuickBooks), and Firestore takes at most 500 writes at once.
 */
const LINES_PER_TX = 120;
/** Most movements loaded at once on the movements screen. */
const MOVES_LIMIT = 2000;

interface LiveStock {
  readonly uid: string | undefined;
  readonly stock: WritableSignal<ReadonlyMap<string, Stock> | undefined>;
  readonly error: WritableSignal<boolean>;
  users: number;
  idle?: ReturnType<typeof setTimeout>;
  stop: (() => void) | null;
  closed: boolean;
}

/** One line of goods received. */
export interface ReceiptLine {
  readonly item: Produce;
  readonly qty: number;
  readonly cost: number | null;
}

export interface Receipt {
  readonly day: string;
  readonly supplier: string;
  readonly ref: string;
  readonly lines: readonly ReceiptLine[];
}

/** One counted item: boxes found, and why fewer when that is the case. */
export interface CountLine {
  readonly item: Produce;
  readonly counted: number;
  readonly reason: CountReason;
  /** Text of its movement, when not the count's ("Inventario inicial"). */
  readonly note?: string;
}

/** One sales line to take out, already paired with its item. */
export interface SaleToApply {
  readonly line: SalesLine;
  readonly item: Produce;
}

/** A movement to write: the item and how many boxes in (+) or out (−). */
interface Change {
  readonly item: Produce;
  readonly qty: number;
  readonly kind: MoveKind;
  readonly day: string;
  readonly ref: string;
  readonly party: string;
  readonly cost: number | null;
  /** Goods received also stamp the stock's last arrival. */
  readonly arrival?: boolean;
  /** A count sets the boxes instead of adding: qty is then what was counted. */
  readonly setTo?: boolean;
  /** QuickBooks line written in the same transaction, so it is never applied twice. */
  readonly sale?: SalesLine;
}

/** Stock of the fresh produce, its movements, and the QuickBooks sales imports. */
@Service()
export class InventoryService {
  private readonly auth = inject(FIREBASE_AUTH);
  private readonly session = inject(AuthService);
  private readonly firestore = inject(FirestoreLoader);

  private live: LiveStock | null = null;

  constructor() {
    onAuthStateChanged(this.auth, (user) => {
      if (this.live && user?.uid !== this.live.uid) this.close(this.live);
    });
  }

  /**
   * The stock of every item, by item id, while the calling component is alive. One listener
   * shared by the inventory screens and the home page.
   */
  watchStock(destroyRef = inject(DestroyRef)) {
    const live = (this.live ??= this.open());
    live.users++;
    clearTimeout(live.idle);
    destroyRef.onDestroy(() => {
      live.users--;
      if (live.users > 0 || live !== this.live) return;
      live.idle = setTimeout(() => this.close(live), KEEP_ALIVE_MS);
    });
    return { stock: live.stock.asReadonly(), error: live.error.asReadonly() };
  }

  private open(): LiveStock {
    const live: LiveStock = {
      uid: this.auth.currentUser?.uid,
      stock: signal(undefined),
      error: signal(false),
      users: 0,
      stop: null,
      closed: false,
    };
    const fail = () => {
      live.error.set(true);
      if (this.live === live) this.live = null;
      live.stop?.();
    };
    this.firestore.load().then(({ db, collection, onSnapshot }) => {
      if (live.closed) return;
      live.stop = onSnapshot(
        collection(db, STOCK_COLLECTION),
        (snap) => live.stock.set(new Map(snap.docs.map((d) => [d.id, toStock(d.id, d.data())]))),
        fail,
      );
    }, fail);
    return live;
  }

  private close(live: LiveStock): void {
    live.closed = true;
    clearTimeout(live.idle);
    live.stop?.();
    if (this.live === live) this.live = null;
  }

  private who() {
    return {
      by: this.auth.currentUser?.uid ?? null,
      byName: (this.session.user()?.name ?? '').slice(0, INVENTORY_MAX.byName),
    };
  }

  /** Goods received: adds the boxes. */
  async receive(receipt: Receipt): Promise<void> {
    const lines = receipt.lines.filter((l) => l.qty > 0);
    await this.apply(
      lines.map((l) => ({
        item: l.item,
        qty: l.qty,
        kind: 'in',
        day: receipt.day,
        ref: receipt.ref.trim().slice(0, INVENTORY_MAX.ref),
        party: receipt.supplier.trim().slice(0, INVENTORY_MAX.party),
        cost: l.cost !== null && l.cost >= 0 ? Math.round(l.cost * 100) / 100 : null,
        arrival: true,
      })),
    );
  }

  /** A loss, gift or other change typed by hand: qty is negative to take boxes out. */
  async adjust(item: Produce, kind: AdjustKind, qty: number, note: string): Promise<void> {
    if (!qty) return;
    await this.apply([
      {
        item,
        qty,
        kind,
        day: todayIso(),
        ref: note.trim().slice(0, INVENTORY_MAX.note),
        party: '',
        cost: null,
      },
    ]);
  }

  /** A physical count: sets each item to what was found, recording the difference. */
  async count(lines: readonly CountLine[], note: string): Promise<void> {
    await this.apply(
      lines.map((l) => ({
        item: l.item,
        qty: l.counted,
        kind: l.reason,
        day: todayIso(),
        ref: (l.note ?? note).slice(0, INVENTORY_MAX.note),
        party: '',
        cost: null,
        setTo: true,
      })),
    );
  }

  /** Sets the alert level of one item (null: no alert). */
  async setMin(item: Produce, min: number | null): Promise<void> {
    const { db, doc, runTransaction, serverTimestamp } = await this.firestore.load();
    const ref = doc(db, STOCK_COLLECTION, item.id);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const now = snap.exists() ? toStock(snap.id, snap.data()) : null;
      tx.set(ref, {
        qty: now?.qty ?? 0,
        min: min === null ? null : roundQty(min),
        lastInAt: now?.lastInAt ?? null,
        countedAt: now?.countedAt ?? null,
        updatedAt: serverTimestamp(),
        updatedBy: this.auth.currentUser?.uid ?? null,
      });
    });
  }

  /**
   * Takes the paired QuickBooks lines out of the stock (credit memos put boxes back), marks
   * each line as applied, remembers the pairings and records the import. Lines applied in an
   * earlier import are skipped, also if two people import the same report at once.
   */
  async importSales(
    fileName: string,
    apply: readonly SaleToApply[],
    allLines: readonly SalesLine[],
    pairings: ReadonlyMap<string, { item: string; produceId: string | null }>,
  ): Promise<number> {
    const { db, collection, doc, writeBatch, serverTimestamp } = await this.firestore.load();
    const uid = this.auth.currentUser?.uid ?? null;

    // Pairings first: even if nothing is taken out, the choices are kept for next time.
    const entries = [...pairings.values()];
    for (let i = 0; i < entries.length; i += 400) {
      const batch = writeBatch(db);
      for (const p of entries.slice(i, i + 400)) {
        batch.set(doc(db, QB_MAP_COLLECTION, itemKey(p.item)), {
          item: p.item.slice(0, INVENTORY_MAX.item),
          produceId: p.produceId,
          updatedAt: serverTimestamp(),
          updatedBy: uid,
        });
      }
      await batch.commit();
    }

    const applied = await this.apply(
      apply.map(({ line, item }) => ({
        item,
        qty: -line.qty,
        kind: line.qty < 0 ? 'return' : 'sale',
        day: line.date || todayIso(),
        ref: `${line.type} ${line.num}`.trim().slice(0, INVENTORY_MAX.ref),
        party: line.customer.slice(0, INVENTORY_MAX.party),
        cost: null,
        sale: line,
      })),
    );

    const span = reportSpan(allLines);
    await writeBatch(db)
      .set(doc(collection(db, IMPORTS_COLLECTION)), {
        fileName: fileName.slice(0, INVENTORY_MAX.ref),
        from: span.from,
        to: span.to,
        invoices: span.invoices,
        lines: applied.lines,
        boxes: roundQty(applied.boxes),
        firstNum: span.firstNum.slice(0, 40),
        lastNum: span.lastNum.slice(0, 40),
        at: serverTimestamp(),
        ...this.who(),
      })
      .commit();
    return applied.lines;
  }

  /**
   * Writes the movements in transactions of a few dozen lines: reads each stock, works out
   * the boxes after, then writes the stock and the movement together.
   */
  private async apply(changes: readonly Change[]): Promise<{ lines: number; boxes: number }> {
    const { db, collection, doc, runTransaction, serverTimestamp } = await this.firestore.load();
    const entryId = doc(collection(db, MOVES_COLLECTION)).id;
    const who = this.who();
    let lines = 0;
    let boxes = 0;
    for (let i = 0; i < changes.length; i += LINES_PER_TX) {
      const chunk = changes.slice(i, i + LINES_PER_TX);
      const done = await runTransaction(db, async (tx) => {
        const ids = [...new Set(chunk.map((c) => c.item.id))];
        const refs = new Map(ids.map((id) => [id, doc(db, STOCK_COLLECTION, id)]));
        const stock = new Map<string, Stock | null>();
        for (const [id, ref] of refs) {
          const snap = await tx.get(ref);
          stock.set(id, snap.exists() ? toStock(snap.id, snap.data()) : null);
        }
        const saleRefs = new Map<SalesLine, DocumentReference>();
        const skip = new Set<SalesLine>();
        for (const c of chunk) {
          if (!c.sale) continue;
          const ref = doc(db, QB_LINES_COLLECTION, c.sale.key);
          saleRefs.set(c.sale, ref);
          if ((await tx.get(ref)).exists()) skip.add(c.sale);
        }
        let count = 0;
        let total = 0;
        const touched = new Set<string>();
        const changed = new Set<string>();
        const counted = new Set<string>();
        for (const c of chunk) {
          if (c.sale && skip.has(c.sale)) continue;
          const now = stock.get(c.item.id) ?? null;
          const before = now?.qty ?? 0;
          const after = roundQty(c.setTo ? c.qty : before + c.qty);
          const delta = roundQty(after - before);
          if (c.setTo) {
            // A count that matches still says the item was counted.
            counted.add(c.item.id);
            changed.add(c.item.id);
          }
          if (delta === 0) continue;
          stock.set(c.item.id, {
            id: c.item.id,
            qty: after,
            min: now?.min ?? null,
            lastInAt: now?.lastInAt ?? null,
            countedAt: now?.countedAt ?? null,
          });
          changed.add(c.item.id);
          if (c.arrival) touched.add(c.item.id);
          this.writeMove(tx, doc(collection(db, MOVES_COLLECTION)), c, delta, after, entryId, {
            ...who,
            at: serverTimestamp(),
          });
          if (c.sale) {
            tx.set(saleRefs.get(c.sale)!, {
              type: c.sale.type.slice(0, 40),
              num: c.sale.num.slice(0, 40),
              item: c.sale.item.slice(0, INVENTORY_MAX.item),
              qty: c.sale.qty,
              produceId: c.item.id,
              at: serverTimestamp(),
              by: who.by,
            });
          }
          count++;
          total -= delta;
        }
        for (const id of changed) {
          const s = stock.get(id);
          tx.set(refs.get(id)!, {
            qty: s?.qty ?? 0,
            min: s?.min ?? null,
            lastInAt: touched.has(id) ? serverTimestamp() : (s?.lastInAt ?? null),
            countedAt: counted.has(id) ? serverTimestamp() : (s?.countedAt ?? null),
            updatedAt: serverTimestamp(),
            updatedBy: who.by,
          });
        }
        return { count, total };
      });
      lines += done.count;
      boxes += done.total;
    }
    return { lines, boxes };
  }

  private writeMove(
    tx: Transaction,
    ref: DocumentReference,
    c: Change,
    qty: number,
    after: number,
    entryId: string,
    stamp: { by: string | null; byName: string; at: unknown },
  ): void {
    tx.set(ref, {
      produceId: c.item.id,
      name: c.item.name,
      unit: c.item.unit,
      category: c.item.category,
      kind: c.kind,
      qty,
      after,
      day: c.day,
      ref: c.ref,
      party: c.party,
      cost: c.cost,
      entryId,
      ...stamp,
    });
  }

  /** Movements since a day (all with null), newest first. */
  async movesSince(start: Date | null): Promise<readonly Move[]> {
    const { db, collection, getDocs, query, where, orderBy, limit, Timestamp } =
      await this.firestore.load();
    const base = collection(db, MOVES_COLLECTION);
    const snap = await getDocs(
      start
        ? query(
            base,
            where('at', '>=', Timestamp.fromDate(start)),
            orderBy('at', 'desc'),
            limit(MOVES_LIMIT),
          )
        : query(base, orderBy('at', 'desc'), limit(MOVES_LIMIT)),
    );
    return snap.docs.map((d) => toMove(d.id, d.data()));
  }

  /** The movements of one item, newest first. */
  async movesOf(produceId: string): Promise<readonly Move[]> {
    const { db, collection, getDocs, query, where } = await this.firestore.load();
    const snap = await getDocs(
      query(collection(db, MOVES_COLLECTION), where('produceId', '==', produceId)),
    );
    return snap.docs.map((d) => toMove(d.id, d.data())).sort(compareMoves);
  }

  /** The lines of the last goods received, to repeat them. */
  async lastReceipt(): Promise<readonly Move[]> {
    const { db, collection, getDocs, query, where, orderBy, limit } = await this.firestore.load();
    const recent = await getDocs(
      query(collection(db, MOVES_COLLECTION), orderBy('at', 'desc'), limit(300)),
    );
    const last = recent.docs.map((d) => toMove(d.id, d.data())).find((m) => m.kind === 'in');
    if (!last) return [];
    const snap = await getDocs(
      query(collection(db, MOVES_COLLECTION), where('entryId', '==', last.entryId)),
    );
    return snap.docs.map((d) => toMove(d.id, d.data())).filter((m) => m.kind === 'in');
  }

  /** The last QuickBooks import, or null when there was none. */
  async lastImport(): Promise<SalesImport | null> {
    const { db, collection, getDocs, query, orderBy, limit } = await this.firestore.load();
    const snap = await getDocs(
      query(collection(db, IMPORTS_COLLECTION), orderBy('at', 'desc'), limit(1)),
    );
    const d = snap.docs[0];
    return d ? toSalesImport(d.id, d.data()) : null;
  }

  /** Remembered pairings of QuickBooks items. */
  async itemMap(): Promise<ItemMap> {
    const { db, collection, getDocs } = await this.firestore.load();
    const snap = await getDocs(collection(db, QB_MAP_COLLECTION));
    const map = new Map<string, string | null>();
    for (const d of snap.docs) {
      const data = d.data();
      const id = data['produceId'];
      if (typeof data['item'] === 'string') {
        map.set(fold(data['item']), typeof id === 'string' && id ? id : null);
      }
    }
    return map;
  }

  /** Which of these lines were already applied, by their invoice numbers. */
  async importedKeys(lines: readonly SalesLine[]): Promise<ReadonlySet<string>> {
    const { db, collection, getDocs, query, where } = await this.firestore.load();
    const nums = [...new Set(lines.map((l) => l.num).filter(Boolean))];
    const keys = new Set<string>();
    for (let i = 0; i < nums.length; i += 30) {
      const snap = await getDocs(
        query(collection(db, QB_LINES_COLLECTION), where('num', 'in', nums.slice(i, i + 30))),
      );
      for (const d of snap.docs) keys.add(d.id);
    }
    return keys;
  }
}

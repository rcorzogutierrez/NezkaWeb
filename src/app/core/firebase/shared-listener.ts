import { type DestroyRef, type Signal, type WritableSignal, signal } from '@angular/core';
import { type Auth, onAuthStateChanged } from 'firebase/auth';
import type { FirestoreKit, FirestoreLoader } from './firestore.loader';

/** How long a shared listener stays open after the last page that uses it closes. */
export const KEEP_ALIVE_MS = 5 * 60_000;

/** Starts the Firestore listener: calls `next` with each new value and `fail` on an error. */
export type Subscribe<T> = (
  kit: FirestoreKit,
  next: (value: T) => void,
  fail: () => void,
) => () => void;

interface Live<T> {
  /** Who opened it; a different user (or none) closes it. */
  readonly uid: string | undefined;
  readonly value: WritableSignal<T | undefined>;
  readonly error: WritableSignal<boolean>;
  users: number;
  idle?: ReturnType<typeof setTimeout>;
  stop: (() => void) | null;
  closed: boolean;
}

/**
 * One Firestore listener shared by every page that shows the same collection. Firestore charges
 * one read per document when a listener starts and then one per changed document, so sharing it
 * means moving between pages costs no new reads. It stays open a few minutes after the last page
 * leaves, and closes at once on sign-out so nothing is left in memory (there is no persistent
 * cache on purpose, see the idle sign-out). After an error the next page starts a new one.
 */
export class SharedListener<T> {
  private live: Live<T> | null = null;

  constructor(
    private readonly auth: Auth,
    private readonly firestore: FirestoreLoader,
    private readonly subscribe: Subscribe<T>,
  ) {
    onAuthStateChanged(auth, (user) => {
      if (this.live && user?.uid !== this.live.uid) this.close(this.live);
    });
  }

  /** The live value while the page that owns `destroyRef` is alive. */
  watch(destroyRef: DestroyRef): { value: Signal<T | undefined>; error: Signal<boolean> } {
    const live = (this.live ??= this.open());
    live.users++;
    clearTimeout(live.idle);
    destroyRef.onDestroy(() => {
      live.users--;
      if (live.users > 0 || live !== this.live) return;
      live.idle = setTimeout(() => this.close(live), KEEP_ALIVE_MS);
    });
    return { value: live.value.asReadonly(), error: live.error.asReadonly() };
  }

  /** What an open listener already loaded, or undefined when none is open or it failed. */
  current(): T | undefined {
    const live = this.live;
    return live && !live.error() ? live.value() : undefined;
  }

  private open(): Live<T> {
    const live: Live<T> = {
      uid: this.auth.currentUser?.uid,
      value: signal(undefined),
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
    this.firestore.load().then((kit) => {
      if (live.closed) return;
      live.stop = this.subscribe(kit, (value) => live.value.set(value), fail);
    }, fail);
    return live;
  }

  private close(live: Live<T>): void {
    live.closed = true;
    clearTimeout(live.idle);
    live.stop?.();
    if (this.live === live) this.live = null;
  }
}

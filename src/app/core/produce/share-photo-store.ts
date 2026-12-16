import { DOCUMENT, InjectionToken, inject } from '@angular/core';

/** A price-list photo as kept on this device. */
export interface StoredSharePhoto {
  readonly key: number;
  readonly produceId: string;
  readonly name: string;
  readonly file: File;
}

/** Where the price-list photos and the "text already sent" mark wait while the tab is open. */
export interface SharePhotoStore {
  load(): Promise<readonly StoredSharePhoto[]>;
  put(photo: StoredSharePhoto): Promise<void>;
  remove(key: number): Promise<void>;
  textSent(): boolean;
  setTextSent(sent: boolean): void;
}

const DB_NAME = 'nezka-share-photos';
const STORE = 'photos';
const TAB_KEY = 'nezka.sharePhotos.tab';
const SENT_KEY = 'nezka.sharePhotos.textSent';

interface Row extends StoredSharePhoto {
  readonly tab: string;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Keeps the photos in this browser only (IndexedDB, never Firebase), tied to this tab through
 * sessionStorage. When the phone opens WhatsApp it may close Chrome's tab to free memory; when the
 * person comes back the tab reloads and the photos are still there for step 2. A new tab starts
 * clean, and photos of other tabs are dropped, so nothing piles up.
 */
export function browserSharePhotoStore(win: Window): SharePhotoStore {
  const session = win.sessionStorage;
  let tab = session.getItem(TAB_KEY);
  if (!tab) {
    tab = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    session.setItem(TAB_KEY, tab);
  }
  const thisTab = tab;
  let db: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    db ??= new Promise((resolve, reject) => {
      const req = win.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'key' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return db;
  };
  const store = async (mode: IDBTransactionMode) =>
    (await open()).transaction(STORE, mode).objectStore(STORE);

  return {
    async load() {
      const rows = (await request((await store('readonly')).getAll())) as Row[];
      const mine = rows.filter((row) => row.tab === thisTab);
      const others = rows.filter((row) => row.tab !== thisTab);
      if (others.length) {
        const rw = await store('readwrite');
        for (const row of others) rw.delete(row.key);
      }
      return mine
        .sort((a, b) => a.key - b.key)
        .map(({ key, produceId, name, file }) => ({ key, produceId, name, file }));
    },
    async put(photo) {
      await request((await store('readwrite')).put({ ...photo, tab: thisTab } satisfies Row));
    },
    async remove(key) {
      await request((await store('readwrite')).delete(key));
    },
    textSent: () => session.getItem(SENT_KEY) === '1',
    setTextSent(sent) {
      if (sent) session.setItem(SENT_KEY, '1');
      else session.removeItem(SENT_KEY);
    },
  };
}

/** Keeps nothing: for browsers without IndexedDB, and for tests. */
export function memorySharePhotoStore(): SharePhotoStore {
  let sent = false;
  return {
    load: async () => [],
    put: async () => undefined,
    remove: async () => undefined,
    textSent: () => sent,
    setTextSent: (value) => (sent = value),
  };
}

export const SHARE_PHOTO_STORE = new InjectionToken<SharePhotoStore>('SHARE_PHOTO_STORE', {
  factory: () => {
    const win = inject(DOCUMENT).defaultView;
    try {
      if (win?.indexedDB && win.sessionStorage) return browserSharePhotoStore(win);
    } catch {
      // Private mode or storage turned off: photos live only in the page, as before.
    }
    return memorySharePhotoStore();
  },
});

import { Service, computed, effect, inject, signal, untracked } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { destinationOf, recordKindOf } from './destinations';
import { type Usage, addRecent, addVisit, cleanPath, parseUsage } from './usage';

const KEY_PREFIX = 'nezka.usage.';

/** localStorage can be missing or throw (private windows, blocked site data). */
function store(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Counts the screens each person opens and remembers the last records, in this browser
 * only: nothing goes to Firebase. Started by the shell, so every signed-in page counts.
 */
@Service()
export class UsageService {
  private readonly auth = inject(AuthService);
  private readonly saved = signal<{ uid: string; usage: Usage } | null>(null);

  /** What the signed-in person has used, read from storage the first time. */
  readonly usage = computed<Usage>(() => {
    const uid = this.auth.user()?.uid;
    if (!uid) return parseUsage(null);
    const saved = this.saved();
    return saved?.uid === uid ? saved.usage : parseUsage(this.read(uid));
  });

  constructor() {
    inject(Router).events.subscribe((e) => {
      if (e instanceof NavigationEnd) this.visit(e.urlAfterRedirects, Date.now());
    });
  }

  /** A page was opened. */
  visit(url: string, now: number): void {
    const path = cleanPath(url);
    const destination = destinationOf(path);
    if (!destination) return;
    let usage = addVisit(this.usage(), destination.key, now);
    const isScreen = path === destination.path && !('action' in destination);
    if (isScreen || recordKindOf(path)) usage = addRecent(usage, { path, at: now });
    this.write(usage);
  }

  /** The record open at `url` is called `title` (and `detail`, such as its Ref.). */
  remember(url: string, title: string, detail = ''): void {
    const path = cleanPath(url);
    if (!title.trim() || !recordKindOf(path)) return;
    this.write(addRecent(this.usage(), { path, at: Date.now(), title, detail }));
  }

  private read(uid: string): string | null {
    try {
      return store()?.getItem(KEY_PREFIX + uid) ?? null;
    } catch {
      return null;
    }
  }

  private write(usage: Usage): void {
    const uid = this.auth.user()?.uid;
    if (!uid || usage === this.usage()) return;
    this.saved.set({ uid, usage });
    try {
      store()?.setItem(KEY_PREFIX + uid, JSON.stringify(usage));
    } catch {
      // Storage full or blocked: the order just doesn't learn in this browser.
    }
  }
}

/**
 * For a page that edits one record: once it has loaded, list it by name among the recent
 * records on the home page. Call from the constructor.
 */
export function rememberOpenRecord(
  record: () => { readonly title: string; readonly detail?: string } | null | undefined,
): void {
  const usage = inject(UsageService);
  const router = inject(Router);
  effect(() => {
    const r = record();
    if (r) untracked(() => usage.remember(router.url, r.title, r.detail));
  });
}

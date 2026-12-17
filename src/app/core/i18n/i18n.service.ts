import { DOCUMENT, Service, computed, effect, inject, signal } from '@angular/core';
import { type Messages, es } from './messages.es';

export type Language = 'es' | 'en';
export const LANGUAGES: readonly Language[] = ['es', 'en'];

const STORAGE_KEY = 'nezka.idioma';

/**
 * Texts already in memory. Spanish, the usual language, ships with the app; English is
 * downloaded the first time someone needs it, so Spanish users don't load it.
 */
const loaded: Partial<Record<Language, Messages>> = { es };

const download: Record<Language, () => Promise<Messages>> = {
  es: () => Promise.resolve(es),
  en: () => import('./messages.en').then((m) => m.en),
};

/** Puts a language's texts in memory ahead of time (tests use it to skip the download). */
export function preloadLanguage(language: Language, messages: Messages): void {
  loaded[language] = messages;
}

function storedLanguage(): Language | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === 'es' || value === 'en' ? value : null;
  } catch {
    return null;
  }
}

/** Spanish unless the browser asks for English. */
function browserLanguage(): Language {
  const preferred = typeof navigator === 'undefined' ? [] : (navigator.languages ?? []);
  const first = preferred.find((l) => /^(es|en)\b/i.test(l));
  return first?.toLowerCase().startsWith('en') ? 'en' : 'es';
}

/**
 * Runtime translations held in signals: switching language updates every screen at once,
 * without reloading. Texts live in typed catalogs, so a missing translation fails the build.
 * `language` is the language on screen: it changes once its texts are in memory.
 */
@Service()
export class I18nService {
  private readonly document = inject(DOCUMENT);
  private readonly wanted = storedLanguage() ?? browserLanguage();
  /** The last language asked for; a slower download that finishes later doesn't win. */
  private target: Language = this.wanted;
  private loading: Promise<void> = Promise.resolve();

  readonly language = signal<Language>(loaded[this.wanted] ? this.wanted : 'es');
  /** The texts of the current language: `t().auth.login.title`. */
  readonly t = computed(() => loaded[this.language()] ?? es);

  constructor() {
    effect(() => {
      this.document.documentElement.lang = this.language();
    });
    if (this.language() !== this.wanted) this.loading = this.show(this.wanted);
  }

  /** Resolves once the language chosen at start-up is on screen (or failed to download). */
  ready(): Promise<void> {
    return this.loading;
  }

  use(language: Language): void {
    try {
      localStorage.setItem(STORAGE_KEY, language);
    } catch {
      // Private mode: the choice lasts until the tab closes.
    }
    this.loading = this.show(language);
  }

  /** Shows `language` now if its texts are in memory, otherwise as soon as they arrive. */
  private show(language: Language): Promise<void> {
    this.target = language;
    if (loaded[language]) {
      this.language.set(language);
      return Promise.resolve();
    }
    return download[language]().then(
      (messages) => {
        loaded[language] = messages;
        if (this.target === language) this.language.set(language);
      },
      // Offline before the app was cached: stay in the language on screen.
      () => undefined,
    );
  }
}

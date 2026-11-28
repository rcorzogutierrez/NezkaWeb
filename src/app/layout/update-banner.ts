import { Component, DOCUMENT, DestroyRef, InjectionToken, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SwUpdate } from '@angular/service-worker';
import { LucideRefreshCw } from '@lucide/angular';
import { I18nService } from '../core/i18n/i18n.service';
import { UnsavedChanges } from '../core/session/unsaved-changes.service';

/** An app left open (or installed on a phone) looks for a new version this often. */
export const UPDATE_CHECK_MS = 30 * 60_000;

/** Reloads the page. A token so tests can watch it instead of reloading jsdom. */
export const PAGE_RELOAD = new InjectionToken<() => void>('PAGE_RELOAD', {
  factory: () => {
    const document = inject(DOCUMENT);
    return () => document.location.reload();
  },
});

/**
 * After a deploy, the installed app keeps running the version it already has. When the
 * service worker has downloaded the new one, this bar offers to switch to it. Nothing reloads
 * on its own, so a form being filled in is never lost.
 */
@Component({
  selector: 'app-update-banner',
  imports: [LucideRefreshCw],
  template: `
    <div role="status" aria-live="polite">
      @if (ready()) {
        <div
          class="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-lg flex-col gap-3 rounded-2xl bg-white p-4 text-ink shadow-panel ring-1 ring-line sm:flex-row sm:items-center"
        >
          <div class="flex min-w-0 flex-1 items-start gap-3">
            <span
              class="grid size-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-600"
              aria-hidden="true"
            >
              <svg lucideRefreshCw class="size-[1.125rem]"></svg>
            </span>
            <div class="min-w-0 text-[0.9375rem] leading-snug">
              <p class="font-semibold">{{ t().update.available }}</p>
              @if (unsaved()) {
                <p class="mt-1 text-ink-muted">{{ t().update.unsaved }}</p>
              }
            </div>
          </div>
          <div class="flex shrink-0 justify-end gap-2">
            <button type="button" class="btn-secondary" (click)="ready.set(false)">
              {{ t().update.dismiss }}
            </button>
            <button type="button" class="btn-primary" (click)="reload()">
              {{ t().update.reload }}
            </button>
          </div>
        </div>
      }
    </div>
  `,
  host: {
    // Phones keep an installed app in memory for days: look again whenever it comes back.
    '(document:visibilitychange)': 'onVisible()',
  },
})
export class UpdateBanner {
  private readonly updates = inject(SwUpdate);
  private readonly document = inject(DOCUMENT);
  private readonly reloadPage = inject(PAGE_RELOAD);
  protected readonly t = inject(I18nService).t;
  protected readonly unsaved = inject(UnsavedChanges).any;
  protected readonly ready = signal(false);

  constructor() {
    if (!this.updates.isEnabled) return;
    this.updates.versionUpdates.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event.type === 'VERSION_READY') this.ready.set(true);
    });
    // The cached files no longer match the server (rare): only a fresh load recovers.
    this.updates.unrecoverable.pipe(takeUntilDestroyed()).subscribe(() => this.reloadPage());
    const timer = setInterval(() => this.check(), UPDATE_CHECK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  protected onVisible(): void {
    if (this.document.visibilityState === 'visible') this.check();
  }

  private check(): void {
    if (!this.updates.isEnabled) return;
    // Offline or a server hiccup: the next check tries again.
    this.updates.checkForUpdate().catch(() => undefined);
  }

  protected async reload(): Promise<void> {
    // A reload alone also lands on the new version; activating first makes it certain.
    await this.updates.activateUpdate().catch(() => undefined);
    this.reloadPage();
  }
}

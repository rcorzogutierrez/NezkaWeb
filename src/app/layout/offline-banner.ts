import { Component, inject, signal } from '@angular/core';
import { LucideWifiOff } from '@lucide/angular';
import { I18nService } from '../core/i18n/i18n.service';

/**
 * The installed app opens without internet (the service worker has its files), but the data
 * lives in Firestore. This strip says why nothing loads, and goes away when the signal returns.
 */
@Component({
  selector: 'app-offline-banner',
  imports: [LucideWifiOff],
  template: `
    <div role="status" aria-live="polite">
      @if (offline()) {
        <p
          class="fixed inset-x-4 top-4 z-50 mx-auto flex max-w-md items-center gap-2 rounded-full bg-ink px-4 py-2.5 text-sm font-medium text-white shadow-panel"
        >
          <svg lucideWifiOff class="size-4 shrink-0" aria-hidden="true"></svg>
          {{ t().connection.offline }}
        </p>
      }
    </div>
  `,
  host: {
    '(window:online)': 'offline.set(false)',
    '(window:offline)': 'offline.set(true)',
  },
})
export class OfflineBanner {
  protected readonly t = inject(I18nService).t;
  protected readonly offline = signal(
    typeof navigator !== 'undefined' && navigator.onLine === false,
  );
}

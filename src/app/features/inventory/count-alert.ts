import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LucideClipboardList } from '@lucide/angular';
import { todayIso } from '../../core/estimates/estimate';
import { I18nService } from '../../core/i18n/i18n.service';
import { countAlert, countDayLabel } from '../../core/inventory/physical-count';
import { PhysicalCountService } from '../../core/inventory/physical-count.service';

/**
 * Warns when four working days (Monday to Saturday) passed without a physical count, or when
 * there was never one, with "Count now". Shown on the home page and on the inventory.
 */
@Component({
  selector: 'app-count-alert',
  imports: [RouterLink, LucideClipboardList],
  template: `
    @if (alert(); as a) {
      <section
        class="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 sm:px-5"
        aria-labelledby="count-alert-title"
      >
        <span
          class="grid size-9 shrink-0 place-items-center rounded-full bg-amber-800 text-white max-sm:hidden"
          aria-hidden="true"
        >
          <svg lucideClipboardList class="size-[1.125rem]"></svg>
        </span>
        <div class="min-w-0 flex-1 basis-60 text-amber-950">
          <h2 id="count-alert-title" class="text-base font-bold">{{ a.title }}</h2>
          <p class="mt-0.5 text-[0.9375rem]">{{ a.body }}</p>
        </div>
        <a routerLink="/inventory/count" class="btn-primary max-sm:w-full">
          {{ t().inventory.countNow }}
        </a>
      </section>
    }
  `,
})
export class CountAlert {
  private readonly i18n = inject(I18nService);
  protected readonly t = this.i18n.t;
  private readonly counts = inject(PhysicalCountService).watch().counts;

  protected readonly alert = computed(() => {
    const counts = this.counts();
    if (!counts) return null;
    const alert = countAlert(counts, todayIso());
    if (!alert) return null;
    const inv = this.t().inventory;
    if (!alert.last) return { title: inv.alertNeverTitle, body: inv.alertNeverBody };
    const day = countDayLabel(alert.last.day, this.i18n.language(), true);
    return {
      title: inv.alertTitle(alert.days),
      body: `${inv.alertLast(day, alert.last.countedBy)} ${inv.alertRule}`,
    };
  });
}

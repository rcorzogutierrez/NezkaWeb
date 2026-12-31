import { Component, inject, input } from '@angular/core';
import { I18nService } from '../../core/i18n/i18n.service';
import type { CountStatus } from '../../core/inventory/physical-count';

const CLASSES: Record<CountStatus, string> = {
  open: 'bg-brand-50 text-brand-800',
  done: 'bg-amber-50 text-amber-900 ring-1 ring-amber-300',
  adjusted: 'bg-success-50 text-success-700',
  saved: 'bg-canvas text-ink-muted ring-1 ring-line-strong',
};

/** "Contando" / "Sin ajustar" / "Ajustado" / "Guardado sin ajustar" pill; the word says it. */
@Component({
  selector: 'app-count-status',
  template: `<span
    class="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap"
    [class]="classes[status()]"
    >{{ t().inventory.statuses[status()] }}</span
  >`,
})
export class CountStatusBadge {
  protected readonly t = inject(I18nService).t;
  protected readonly classes = CLASSES;
  readonly status = input.required<CountStatus>();
}

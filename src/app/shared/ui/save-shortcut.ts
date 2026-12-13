import { Component, Directive, ElementRef, inject, input } from '@angular/core';
import { I18nService } from '../../core/i18n/i18n.service';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** Ctrl S (⌘ S on a Mac) submits the form it sits on, unless a dialog is open. */
@Directive({
  selector: 'form[appSaveShortcut]',
  host: { '(document:keydown)': 'onKey($event)' },
})
export class SaveShortcutDirective {
  private readonly form = inject<ElementRef<HTMLFormElement>>(ElementRef);

  protected onKey(event: KeyboardEvent): void {
    if (
      event.key.toLowerCase() !== 's' ||
      !(event.ctrlKey || event.metaKey) ||
      event.altKey ||
      event.shiftKey
    )
      return;
    event.preventDefault();
    if (document.querySelector('dialog[open]')) return;
    this.form.nativeElement.requestSubmit();
  }
}

/** The "Ctrl + S" reminder on the right of a save bar, with "Unsaved changes" when dirty. */
@Component({
  selector: 'app-save-shortcut',
  template: `
    @if (dirty()) {
      <span class="size-2 rounded-full bg-brand-600" aria-hidden="true"></span>
      {{ t().form.unsaved }} ·
    }
    <kbd class="rounded border border-b-2 border-line-strong px-1.5 font-sans text-xs">{{
      mac ? '⌘' : 'Ctrl'
    }}</kbd>+<kbd class="rounded border border-b-2 border-line-strong px-1.5 font-sans text-xs"
      >S</kbd
    >
  `,
  host: { class: 'ml-auto hidden items-center gap-1.5 text-sm text-ink-muted md:flex' },
})
export class SaveShortcut {
  readonly dirty = input(false);
  protected readonly t = inject(I18nService).t;
  protected readonly mac = isMac;
}

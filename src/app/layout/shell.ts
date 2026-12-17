import { NgOptimizedImage } from '@angular/common';
import {
  Component,
  DestroyRef,
  type ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import {
  LucideDynamicIcon,
  LucideKeyRound,
  LucideLogOut,
  LucideMenu,
  LucideX,
} from '@lucide/angular';
import { filter } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from '../core/auth/auth.service';
import { I18nService } from '../core/i18n/i18n.service';
import { UsageService } from '../core/usage/usage.service';
import { LanguageSwitch } from '../shared/ui/language-switch';
import { IdleLogout } from './idle-logout';
import { ADMIN_NAV_ITEMS, NAV_GROUPS } from './nav-items';
import { WebsitePendingBadge } from './website-pending-badge';

/** Signed-in frame: brand rule, sidebar navigation and the current page. */
@Component({
  selector: 'app-shell',
  imports: [
    NgOptimizedImage,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    LucideDynamicIcon,
    LucideKeyRound,
    LucideLogOut,
    LucideMenu,
    LucideX,
    LanguageSwitch,
    IdleLogout,
    WebsitePendingBadge,
  ],
  templateUrl: './shell.html',
  host: { '(document:keydown.escape)': 'closeMenu()' },
})
export class Shell {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly menuToggle = viewChild<ElementRef<HTMLButtonElement>>('menuToggle');
  private readonly menuClose = viewChild<ElementRef<HTMLButtonElement>>('menuClose');

  protected readonly t = inject(I18nService).t;
  protected readonly navGroups = NAV_GROUPS;
  protected readonly adminItems = ADMIN_NAV_ITEMS;
  protected readonly isAdmin = this.auth.isAdmin;
  protected readonly menuOpen = signal(false);
  protected readonly user = this.auth.user;
  protected readonly initials = computed(() => {
    const name = this.user()?.name || this.user()?.email || '';
    const parts = name.split(/[\s@.]+/).filter(Boolean);
    return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
  });

  constructor() {
    // Counts the pages opened, for the home page's shortcuts.
    inject(UsageService);

    this.router.events
      .pipe(
        filter((e) => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.closeMenu());

    // The drawer only exists below the lg breakpoint: if the window grows past it while the
    // menu is open, close it so the page does not stay inert.
    const wide = globalThis.matchMedia?.('(min-width: 64rem)');
    if (wide) {
      const onChange = (e: MediaQueryListEvent) => {
        if (e.matches) this.menuOpen.set(false);
      };
      wide.addEventListener('change', onChange);
      inject(DestroyRef).onDestroy(() => wide.removeEventListener('change', onChange));
    }
  }

  /**
   * Phone and tablet menu, a modal drawer: the rest of the page is inert while it is open,
   * focus moves to its close button and goes back to the menu button when it closes.
   */
  protected openMenu(): void {
    this.menuOpen.set(true);
    afterNextRender(() => this.menuClose()?.nativeElement.focus(), { injector: this.injector });
  }

  protected closeMenu(): void {
    if (!this.menuOpen()) return;
    this.menuOpen.set(false);
    afterNextRender(() => this.menuToggle()?.nativeElement.focus(), { injector: this.injector });
  }

  protected async logout(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/login');
  }
}

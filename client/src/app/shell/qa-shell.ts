import { Location, NgOptimizedImage, NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, Injector, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { AccessControl } from '../core/access/access-control';
import { Permission } from '../core/access/role-definitions';
import { AuthSession } from '../core/auth/auth-session';
import { UnsavedChanges } from '../core/forms/unsaved-changes';
import { UnsentQueue } from '../core/http/unsent-queue';
import { NotificationsBell } from '../pages/workspace/notifications/notifications-bell';
import { ResultsFiltersMemory } from '../pages/workspace/results/results-filters-memory';
import { QaTokensLoader, QaUnsentCenter } from '../ui';
import { ActiveCycle } from './active-cycle';
import { QaCyclePanel } from './cycle-panel';
import { WorkspaceLayout } from './workspace-layout';

interface NavItem {
  readonly label: string;
  readonly link: string;
  readonly exact: boolean;
  readonly icon: string;
  /** Same permission as the route guard in `app.routes.ts`: an entry never shows for a refused page. */
  readonly permission: Permission;
}

const ASSESSMENT: readonly NavItem[] = [
  {
    label: 'Overview',
    link: '/',
    exact: true,
    permission: Permission.READ,
    icon: 'M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z',
  },
  {
    label: 'Results',
    link: '/results',
    exact: false,
    permission: Permission.READ,
    icon: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5',
  },
];

const ADMINISTRATION: readonly NavItem[] = [
  {
    label: 'Cycle',
    link: '/cycle',
    exact: false,
    permission: Permission.ADMIN_ACCESS,
    icon: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  },
  {
    label: 'Fields',
    link: '/fields',
    exact: false,
    permission: Permission.ADMIN_ACCESS,
    icon: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  },
  {
    label: 'Assessors',
    link: '/assessors',
    exact: false,
    permission: Permission.ADMIN_ACCESS,
    icon: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  },
];

/**
 * App frame from the "QA Platform" mockup: sidebar, top bar and the workspace area.
 * Used as the layout route of the workspace (child views render in the outlet) and by the home
 * page, which projects the Overview view.
 */
@Component({
  selector: 'qa-shell',
  imports: [NgOptimizedImage, NgTemplateOutlet, RouterLink, RouterLinkActive, RouterOutlet, NotificationsBell, QaUnsentCenter, QaCyclePanel],
  templateUrl: './qa-shell.html',
  styleUrl: './qa-shell.css',
  providers: [ActiveCycle],
  host: {
    class: 'qa-tokens',
    '(document:keydown.escape)': 'closeOverlays()',
  },
})
export class QaShell {
  /** Registers the global stylesheet behind the host class qa-tokens (colors, font). */
  private readonly tokens = inject(QaTokensLoader);
  private readonly session = inject(AuthSession);
  private readonly unsent = inject(UnsentQueue);
  private readonly access = inject(AccessControl);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly unsaved = inject(UnsavedChanges);
  private readonly resultsMemory = inject(ResultsFiltersMemory);
  /** Sidebar card of the active cycle (admins only; the cycles routes are ADMIN). */
  protected readonly activeCycle = inject(ActiveCycle);
  private readonly isAdmin = computed(() => this.access.canAny(Permission.ADMIN_ACCESS));

  protected readonly assessment = computed(() =>
    ASSESSMENT.filter((i) => this.access.canAny(i.permission)),
  );
  protected readonly administration = computed(() =>
    ADMINISTRATION.filter((i) => this.access.canAny(i.permission)),
  );
  /** The top-bar search opens "Results in QA", so it only shows to whoever can open that page. */
  protected readonly canSearch = computed(() => this.access.canAny(Permission.READ));

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  private readonly layout = inject(WorkspaceLayout);
  /**
   * Desktop: sidebar shrinks to an icon rail. The review page starts collapsed (as in the mockup)
   * to leave room for its own section list; the user can still toggle it. Owned by `WorkspaceLayout`
   * so the review page's "Focus" control can collapse it too (DD-14).
   */
  protected readonly collapsed = this.layout.menuCollapsed.asReadonly();
  /** Mobile/tablet: sidebar opens as a drawer over the content. */
  protected readonly mobileNavOpen = signal(false);
  protected readonly userMenuOpen = signal(false);
  /** Phones (< 640 px): the top-bar search opens from a magnifier, in place of the spacer. */
  protected readonly mobileSearchOpen = signal(false);
  private readonly searchBox = viewChild<ElementRef<HTMLInputElement>>('searchBox');
  private readonly searchOpenButton = viewChild<ElementRef<HTMLButtonElement>>('searchOpen');
  private readonly injector = inject(Injector);

  protected readonly email = computed(() => this.session.user()?.email ?? '');
  protected readonly initials = computed(() => {
    const name = this.email().split('@')[0] ?? '';
    const parts = name.split(/[._-]+/).filter(Boolean);
    const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : name.slice(0, 2);
    return letters.toUpperCase();
  });

  constructor() {
    // The Results memory belongs to the signed-in user: claimed now (the shell is up before any page writes to it)
    // and again whenever the user changes, so the next person on this tab does not inherit timeline and filters.
    this.resultsMemory.claim(this.session.user()?.id ?? null);
    effect(() => this.resultsMemory.claim(this.session.user()?.id ?? null));
    // Load the card once the admin role is known, then refresh it on navigation (at most once a minute).
    effect(() => {
      this.url();
      if (!this.isAdmin()) return;
      untracked(() => void this.activeCycle.refresh(!this.cardRequested));
      this.cardRequested = true;
    });
  }
  private cardRequested = false;

  protected toggleMenu(): void {
    this.layout.toggleMenu();
  }

  protected back(): void {
    this.location.back();
  }

  protected forward(): void {
    this.location.forward();
  }

  /**
   * Top-bar search: Enter opens "Results in QA" searched by code or title (its `?q=`). On that page the
   * other filters and the timeline stay; anywhere else it opens the list on the last timeline seen there
   * (the server's default the first time), with only the search. An empty box does nothing: it never clears
   * the list's search nor leaves the page (Yeck, 2026-12-01).
   */
  protected searchResults(event: Event, box: HTMLInputElement): void {
    event.preventDefault();
    const q = box.value.trim().slice(0, 200);
    if (!q) return;
    this.mobileSearchOpen.set(false);
    const segments = this.router.parseUrl(this.router.url).root.children['primary']?.segments ?? [];
    const onResults = segments.length === 1 && segments[0].path === 'results';
    if (onResults) {
      void this.router.navigate(['/results'], { queryParams: { q }, queryParamsHandling: 'merge' });
      return;
    }
    // A timeline the user can no longer open falls back to the server's default (ResultsStore.load).
    const timeline = this.resultsMemory.last?.timelineId ?? null;
    void this.router.navigate(['/results'], { queryParams: { timeline, q } });
  }

  protected openMobileSearch(): void {
    this.mobileSearchOpen.set(true);
    afterNextRender(() => this.searchBox()?.nativeElement.focus(), { injector: this.injector });
  }

  /** Closes the phone search and gives the focus back to its magnifier (not to the page's body). */
  protected closeMobileSearch(): void {
    if (!this.mobileSearchOpen()) return;
    this.mobileSearchOpen.set(false);
    afterNextRender(() => this.searchOpenButton()?.nativeElement.focus(), { injector: this.injector });
  }

  protected closeOverlays(): void {
    this.mobileNavOpen.set(false);
    this.closeMobileSearch();
    this.userMenuOpen.set(false);
  }

  protected signOut(): void {
    // A drawer half filled in asks first (BUG-6): the route guard lets a signed-out session leave without asking.
    if (!this.unsaved.confirmLeave()) return;
    const unsent = this.unsent.count();
    if (
      unsent > 0 &&
      !window.confirm(`You have ${unsent} unsent ${unsent === 1 ? 'change' : 'changes'}. Signing out discards them. Sign out anyway?`)
    ) {
      return;
    }
    this.closeOverlays();
    // Agreed: the next person on this browser must not find this user's writes waiting.
    this.unsent.clearMine();
    // Server logout + local clear + navigation to login (core/auth/auth-session.ts).
    void this.session.signOut();
  }
}

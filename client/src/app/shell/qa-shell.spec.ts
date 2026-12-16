import { CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { NotificationsBell } from '../pages/workspace/notifications/notifications-bell';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AccessControl } from '../core/access/access-control';
import { AuthSession } from '../core/auth/auth-session';
import { UnsavedChanges } from '../core/forms/unsaved-changes';
import { UnsentQueue } from '../core/http/unsent-queue';
import { QaTokensLoader, QaUnsentCenter } from '../ui';
import { ActiveCycle } from './active-cycle';
import { QaShell } from './qa-shell';
import { WorkspaceLayout } from './workspace-layout';
import { ResultsFiltersMemory } from '../pages/workspace/results/results-filters-memory';
import { NO_FILTERS } from '../pages/workspace/results/results-store';

describe('QaShell — sign out', () => {
  const session = { user: signal(null), isSignedIn: () => true, signOut: vi.fn(() => Promise.resolve()) };
  const unsent = { count: () => 0, clearMine: vi.fn() };

  const create = () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthSession, useValue: session },
        { provide: UnsentQueue, useValue: unsent },
        { provide: AccessControl, useValue: { canAny: () => false } },
        { provide: QaTokensLoader, useValue: {} },
      ],
    });
    // Only the sign-out decision is under test: no template, no card requests.
    TestBed.overrideComponent(QaShell, { set: { template: '', providers: [{ provide: ActiveCycle, useValue: { card: signal(null), refresh: vi.fn() } }] } });
    return TestBed.createComponent(QaShell).componentInstance as unknown as { signOut(): void };
  };

  afterEach(() => vi.restoreAllMocks());

  it('a drawer half filled in asks first; "Cancel" keeps the session and the work (BUG-6)', () => {
    const shell = create();
    TestBed.inject(UnsavedChanges).register(() => true);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    session.signOut.mockClear();

    shell.signOut();

    expect(confirm).toHaveBeenCalledWith('You have unsaved changes. Leave this page and discard them?');
    expect(session.signOut).not.toHaveBeenCalled();
  });

  it('the sidebar follows WorkspaceLayout: the review "Focus" control collapses it (DD-14)', () => {
    const shell = create() as unknown as { collapsed(): boolean; toggleMenu(): void };
    const layout = TestBed.inject(WorkspaceLayout);
    expect(shell.collapsed()).toBe(false);

    layout.setFocus(true);
    expect(shell.collapsed()).toBe(true);

    // The shell's own toggle writes to the same state the review page reads.
    shell.toggleMenu();
    expect(layout.menuCollapsed()).toBe(false);
  });

  it('nothing unsaved: signs out without asking', () => {
    const shell = create();
    const confirm = vi.spyOn(window, 'confirm');
    session.signOut.mockClear();

    shell.signOut();

    expect(confirm).not.toHaveBeenCalled();
    expect(session.signOut).toHaveBeenCalledTimes(1);
  });
});

describe('QaShell — top-bar search', () => {
  const create = (canRead: boolean) => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthSession, useValue: { user: signal(null), isSignedIn: () => true, signOut: vi.fn() } },
        { provide: UnsentQueue, useValue: { count: () => 0, clearMine: vi.fn() } },
        { provide: AccessControl, useValue: { canAny: () => canRead } },
        { provide: QaTokensLoader, useValue: {} },
      ],
    });
    TestBed.overrideComponent(QaShell, { set: { template: '', providers: [{ provide: ActiveCycle, useValue: { card: signal(null), refresh: vi.fn() } }] } });
    return TestBed.createComponent(QaShell).componentInstance as unknown as {
      canSearch(): boolean;
      searchResults(event: Event, box: HTMLInputElement): void;
    };
  };
  const box = (value: string) => Object.assign(document.createElement('input'), { value });

  it('shows only to whoever can open "Results in QA"', () => {
    expect(create(true).canSearch()).toBe(true);
    TestBed.resetTestingModule();
    expect(create(false).canSearch()).toBe(false);
  });

  it('Enter opens Results searched by code or title (trimmed), without reloading the page', () => {
    const shell = create(true);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const event = new Event('submit', { cancelable: true });

    shell.searchResults(event, box('  2341  '));

    expect(event.defaultPrevented).toBe(true);
    // Never seen Results yet: no timeline, so the server's default.
    expect(navigate).toHaveBeenCalledWith(['/results'], { queryParams: { timeline: null, q: '2341' } });
  });

  it('from another page it opens Results on the last timeline seen there, with only the search', () => {
    const shell = create(true);
    TestBed.inject(ResultsFiltersMemory).last = { ...NO_FILTERS, timelineId: 7, statuses: ['pending'], programIds: [3], q: 'old' };
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'url', 'get').mockReturnValue('/overview');
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    shell.searchResults(new Event('submit', { cancelable: true }), box('soil'));

    expect(navigate).toHaveBeenCalledWith(['/results'], { queryParams: { timeline: 7, q: 'soil' } });
  });

  it('on Results it keeps the timeline and filters and only changes the search', () => {
    const shell = create(true);
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'url', 'get').mockReturnValue('/results?timeline=4&status=in_review&q=old');
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    shell.searchResults(new Event('submit', { cancelable: true }), box('2341'));

    expect(navigate).toHaveBeenCalledWith(['/results'], { queryParams: { q: '2341' }, queryParamsHandling: 'merge' });
  });

  it('the Results memory is per user: another user on the same tab starts clean, the same user keeps it', () => {
    const user = signal<{ id: number } | null>({ id: 1 });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthSession, useValue: { user, isSignedIn: () => true, signOut: vi.fn() } },
        { provide: UnsentQueue, useValue: { count: () => 0, clearMine: vi.fn() } },
        { provide: AccessControl, useValue: { canAny: () => true } },
        { provide: QaTokensLoader, useValue: {} },
      ],
    });
    TestBed.overrideComponent(QaShell, { set: { template: '', providers: [{ provide: ActiveCycle, useValue: { card: signal(null), refresh: vi.fn() } }] } });
    const memory = TestBed.inject(ResultsFiltersMemory);
    const filters = { ...NO_FILTERS, timelineId: 7, q: 'soil' };

    const first = TestBed.createComponent(QaShell);
    memory.last = filters;
    memory.sort = { key: 'title', dir: 'desc' } as never;
    TestBed.tick();
    expect(memory.last).toBe(filters); // claimed before any page wrote to it

    // The same user again (a new shell after coming back from another layout): kept.
    first.destroy();
    TestBed.createComponent(QaShell);
    TestBed.tick();
    expect(memory.last).toBe(filters);

    // Another user signs in on the same tab.
    user.set({ id: 2 });
    TestBed.tick();
    expect(memory.last).toBeNull();
    expect(memory.sort).toBeNull();
    expect(memory.place).toBeNull();

    // Signed out with the shell still up: nothing left behind either.
    memory.last = filters;
    user.set(null);
    TestBed.tick();
    expect(memory.last).toBeNull();
  });

  it('an empty box does nothing: it neither clears the search on Results nor leaves another page', () => {
    const shell = create(true);
    const router = TestBed.inject(Router);
    const url = vi.spyOn(router, 'url', 'get').mockReturnValue('/results?timeline=4&q=old');
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const event = new Event('submit', { cancelable: true });

    shell.searchResults(event, box('   '));
    url.mockReturnValue('/overview');
    shell.searchResults(new Event('submit', { cancelable: true }), box(''));

    expect(event.defaultPrevented).toBe(true); // the form never reloads the page
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe('QaShell — phones and large text (UX sweep 15-Dec)', () => {
  const render = () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthSession, useValue: { user: signal({ email: 'a.b@cgiar.org' }), isSignedIn: () => true, signOut: vi.fn() } },
        { provide: UnsentQueue, useValue: { count: () => 0, clearMine: vi.fn(), items: () => [], mine: () => [] } },
        { provide: AccessControl, useValue: { canAny: () => true } },
        { provide: QaTokensLoader, useValue: {} },
      ],
    });
    TestBed.overrideComponent(QaShell, {
      set: { providers: [{ provide: ActiveCycle, useValue: { card: signal(null), refresh: vi.fn() } }] },
    });
    // The bell and the unsent center bring their own services; this spec is about the bar and the drawer.
    TestBed.overrideComponent(QaShell, { remove: { imports: [NotificationsBell, QaUnsentCenter] }, add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] } });
    const fixture = TestBed.createComponent(QaShell);
    fixture.detectChanges();
    return fixture;
  };

  it('under 640 px a magnifier opens the top-bar search, focused; Escape closes it', async () => {
    const fixture = render();
    const el = fixture.nativeElement as HTMLElement;
    const form = el.querySelector<HTMLFormElement>('form[role="search"]')!;
    expect(form.classList.contains('hidden')).toBe(true);
    const open = el.querySelector<HTMLButtonElement>('[data-testid="mobile-search-open"]')!;
    expect(open.classList.contains('sm:hidden')).toBe(true);
    open.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(form.classList.contains('hidden')).toBe(false);
    expect(form.classList.contains('flex')).toBe(true);
    expect(document.activeElement).toBe(form.querySelector('input'));
    // Short words on a phone (the long ones were cut with 2x text); the full name stays for screen readers.
    expect(form.querySelector('input')!.placeholder).toBe('Search');
    // The box shrinks so its X fits inside the bar (with 2x text the X was pushed past the right edge).
    expect([...form.querySelector('label')!.classList]).toEqual(expect.arrayContaining(['min-w-0', 'flex-1']));
    expect(form.querySelector('input')!.getAttribute('aria-label')).toBe('Search results by code or title');
    expect(el.querySelector('[data-testid="mobile-search-open"]')).toBeNull();
    // The open box takes the bar on phones: the bell and the user menu step aside.
    expect(el.querySelector('header > div:last-child')!.classList.contains('max-sm:hidden')).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(form.classList.contains('hidden')).toBe(true);
    expect(document.activeElement).toBe(el.querySelector('[data-testid="mobile-search-open"]'));
    expect(el.querySelector('header > div:last-child')!.classList.contains('max-sm:hidden')).toBe(false);
  });

  it('on a phone (no Escape key) the open search closes from its own button', async () => {
    const fixture = render();
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('[data-testid="mobile-search-open"]')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[data-testid="mobile-search-close"]')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(el.querySelector('form[role="search"]')!.classList.contains('hidden')).toBe(true);
    // The focus goes back to the magnifier, not to the page's body (review, 15-Dec).
    expect(document.activeElement).toBe(el.querySelector('[data-testid="mobile-search-open"]'));
  });

  it('under lg the whole drawer scrolls and the logo shrinks to fit instead of being cut', () => {
    const el = render().nativeElement as HTMLElement;
    expect(el.querySelector('aside')!.classList.contains('max-lg:overflow-y-auto')).toBe(true);
    expect(el.querySelector('aside nav')!.classList.contains('max-lg:flex-none')).toBe(true);
    expect(el.querySelector('aside img')!.classList.contains('max-lg:max-w-full')).toBe(true);
  });
});

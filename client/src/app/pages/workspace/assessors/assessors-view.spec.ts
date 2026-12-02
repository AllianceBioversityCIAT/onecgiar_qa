import { Component, WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationStart, Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { CatalogsApi } from '../../../core/api/catalogs-api';
import { UsersApi } from '../../../core/api/users-api';
import { UserSummary } from '../../../core/api/users.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { UnsavedChanges, unsavedChangesGuard } from '../../../core/forms/unsaved-changes';
import { Toasts } from '../../../core/http/toasts';
import { AssessorsView } from './assessors-view';

const u = (id: number, firstName: string, lastName: string, over: Partial<UserSummary> = {}): UserSummary => ({
  id,
  email: `${firstName.toLowerCase()}@cgiar.org`,
  firstName,
  lastName,
  nickname: null,
  accountType: 'sso',
  status: 'active',
  lastSignInAt: null,
  invitation: 'none',
  roles: [{ role: 'ASSESSOR', resultTypes: ['kp'] }],
  programs: 'all',
  exclusions: [],
  ...over,
});

const ACTIVE = [
  u(1, 'Ada', 'Lovelace'),
  u(2, 'Maria', 'Rossi'),
  u(3, 'Mario', 'Bianchi', { roles: [{ role: 'PPU' }] }),
];
const REMOVED = [u(9, 'María', 'Rodríguez', { status: 'inactive', email: 'mr@cgiar.org' })];

@Component({ template: 'cycle' })
class CycleStub {}

/** The view's toolbar state, reached the way the template does. */
interface Toolbar {
  search: WritableSignal<string>;
  filters: Record<'role' | 'type' | 'activity' | 'perm' | 'prog', WritableSignal<readonly string[]>>;
  showRemoved: WritableSignal<boolean>;
  drawerOpen: WritableSignal<boolean>;
  selectView(v: string): Promise<void>;
  openInvite(): void;
}

describe('AssessorsView', () => {
  let router: Router;
  let started: string[];

  const settle = async (harness: RouterTestingHarness) => {
    for (let i = 0; i < 5; i++) {
      await Promise.resolve();
      harness.detectChanges();
    }
    await harness.fixture.whenStable();
    harness.detectChanges();
  };
  const open = async (url: string) => {
    const harness = await RouterTestingHarness.create(url);
    await settle(harness);
    return harness;
  };
  const toolbar = (harness: RouterTestingHarness) => harness.routeDebugElement!.componentInstance as unknown as Toolbar;
  const names = (harness: RouterTestingHarness) =>
    [...(harness.routeNativeElement?.querySelectorAll('tbody tr') ?? [])].map(
      (tr) => tr.querySelector('button[aria-label^="Edit assignment"]')?.textContent?.trim() ?? tr.textContent?.replace(/\s+/g, ' ').trim(),
    );
  const searchBox = (harness: RouterTestingHarness) =>
    harness.routeNativeElement!.querySelector<HTMLInputElement>('input[placeholder^="Search by name"]')!;
  const query = () => new URL('http://x' + router.url).searchParams;

  beforeAll(() => {
    Element.prototype.scrollIntoView ??= () => undefined;
  });

  beforeEach(() => {
    // The drawer and menus measure themselves with ResizeObserver, which jsdom does not have.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        readonly observe = vi.fn();
        readonly unobserve = vi.fn();
        readonly disconnect = vi.fn();
      },
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'assessors', component: AssessorsView, canDeactivate: [unsavedChangesGuard] },
          { path: 'cycle', component: CycleStub },
        ]),
        {
          provide: UsersApi,
          useValue: { listAll: (q: { status?: string } = {}) => of(q.status === 'inactive' ? REMOVED : ACTIVE) },
        },
        {
          provide: CatalogsApi,
          useValue: {
            resultTypes: () => of([{ key: 'kp', name: 'Knowledge product' }]),
            sciencePrograms: () => of([{ id: 441, code: 'SP01', name: 'Breeding' }]),
          },
        },
        { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn() } },
        { provide: AuthSession, useValue: { isSignedIn: () => true } },
      ],
    });
    router = TestBed.inject(Router);
    started = [];
    router.events.subscribe((e) => {
      if (e instanceof NavigationStart) started.push(e.url);
    });
  });

  describe('UX-12: search, filters and tab survive leaving and F5 (they live in the URL)', () => {
    it('writes the toolbar to the URL without new history entries', async () => {
      const harness = await open('/assessors');
      const t = toolbar(harness);
      t.search.set('maria');
      t.filters.role.set(['Assessor']);
      t.filters.activity.set(['Never signed in']);
      t.filters.perm.set(['Lead assessor']);
      await settle(harness);
      const q = query();
      expect(q.get('q')).toBe('maria');
      expect(q.getAll('role')).toEqual(['Assessor']);
      expect(q.getAll('activity')).toEqual(['never']);
      expect(q.getAll('perm')).toEqual(['lead']);
      // Every write replaced the entry: Back still leaves the page in one step.
      const nav = router.lastSuccessfulNavigation();
      expect(nav?.extras.replaceUrl).toBe(true);
    });

    it('F5 (the view created again from the URL) restores search, filters, tab and the rows they leave', async () => {
      const harness = await open('/assessors?q=maria&role=Assessor');
      expect(searchBox(harness).value).toBe('maria');
      expect(toolbar(harness).filters.role()).toEqual(['Assessor']);
      expect(names(harness)).toEqual(['Maria Rossi']);
      expect(harness.routeNativeElement!.textContent).toContain('Role');
    });

    it('F5 on the Removed tab reopens Removed', async () => {
      const removed = await open('/assessors?view=removed');
      expect(toolbar(removed).showRemoved()).toBe(true);
      expect(names(removed)).toEqual(['María Rodríguez']);
    });

    it('going to another page and Back brings the list back as it was left', async () => {
      const harness = await open('/assessors');
      const t = toolbar(harness);
      t.search.set('mari');
      t.filters.role.set(['Assessor']);
      await settle(harness);
      const left = router.url;

      await router.navigateByUrl('/cycle');
      await settle(harness);
      await router.navigateByUrl(left); // browser Back lands on the replaced entry
      await settle(harness);
      const back = toolbar(harness);
      expect(back).not.toBe(t);
      expect(back.search()).toBe('mari');
      expect(back.filters.role()).toEqual(['Assessor']);
      expect(names(harness)).toEqual(['Maria Rossi']);
    });

    it('the Removed tab goes to the URL and comes back with it', async () => {
      const harness = await open('/assessors');
      await toolbar(harness).selectView('removed');
      await settle(harness);
      expect(query().get('view')).toBe('removed');
      await toolbar(harness).selectView('team');
      await settle(harness);
      expect(query().has('view')).toBe(false);
    });

    it('drops values that cannot be valid, also result types and programs the catalogs do not have', async () => {
      const harness = await open('/assessors?role=Boss&role=PPU&activity=nope&perm=lead&perm=x&type=Ghost&type=Knowledge%20product&prog=XX&view=other');
      const t = toolbar(harness);
      expect(t.filters.role()).toEqual(['PPU']);
      expect(t.filters.activity()).toEqual([]);
      expect(t.filters.perm()).toEqual(['Lead assessor']);
      expect(t.filters.type()).toEqual(['Knowledge product']);
      expect(t.filters.prog()).toEqual([]);
      expect(t.showRemoved()).toBe(false);
      // The URL is cleaned to what the toolbar shows.
      const q = query();
      expect(q.getAll('role')).toEqual(['PPU']);
      expect(q.getAll('type')).toEqual(['Knowledge product']);
      expect(q.has('activity') || q.has('prog') || q.has('view')).toBe(false);
    });

    it('a bare /assessors stays bare (no extra navigation) and a sidebar link to it clears the toolbar in place', async () => {
      const harness = await open('/assessors');
      expect(started).toEqual(['/assessors']);
      const t = toolbar(harness);
      t.search.set('ada');
      await settle(harness);
      await router.navigateByUrl('/assessors');
      await settle(harness);
      expect(toolbar(harness)).toBe(t);
      expect(t.search()).toBe('');
      expect(names(harness)).toHaveLength(3);
    });

    it('changing the query keeps an open drawer and never asks to discard unsaved changes', async () => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      const harness = await open('/assessors');
      const t = toolbar(harness);
      t.openInvite();
      TestBed.inject(UnsavedChanges).register(() => true); // a drawer with something typed in it
      await settle(harness);
      t.filters.role.set(['PPU']);
      t.search.set('mario');
      await settle(harness);
      expect(query().get('q')).toBe('mario');
      expect(toolbar(harness)).toBe(t);
      expect(t.drawerOpen()).toBe(true);
      expect(confirm).not.toHaveBeenCalled();
      confirm.mockRestore();
    });
  });

  describe('UX-13: the search ignores accents and case', () => {
    const searchFor = async (q: string, removed = false) => {
      const harness = await open('/assessors');
      if (removed) await toolbar(harness).selectView('removed');
      toolbar(harness).search.set(q);
      await settle(harness);
      return harness;
    };

    it('"rodriguez" finds "María Rodríguez" in Removed', async () => {
      expect(names(await searchFor('rodriguez', true))).toEqual(['María Rodríguez']);
    });

    it('"MARIA" (upper case) finds "Maria Rossi"', async () => {
      expect(names(await searchFor('MARIA'))).toEqual(['Maria Rossi']);
    });

    it('"maría" (with an accent) finds the unaccented "Maria Rossi" too', async () => {
      expect(names(await searchFor('maría'))).toEqual(['Maria Rossi']);
    });
  });

  describe('UX-21: the empty states are not squeezed into a narrow column', () => {
    it('"No one matches your filters." has no fixed or max width around it', async () => {
      const harness = await open('/assessors');
      toolbar(harness).search.set('nobody-at-all');
      await settle(harness);
      const p = [...harness.routeNativeElement!.querySelectorAll('p')].find((x) => x.textContent?.includes('No one matches your filters.'))!;
      expect(p).toBeTruthy();
      for (let el: HTMLElement | null = p; el && el !== harness.routeNativeElement; el = el.parentElement) {
        expect(el.className).not.toMatch(/\b(max-w-\[|w-\[|truncate)/);
      }
    });
  });

  describe('rows of people without a nickname (night 2-dic)', () => {
    it('the role and result-type buttons name the person, never "Change role of : …"', async () => {
      const harness = await open('/assessors');
      await settle(harness);
      const labels = [...(harness.routeNativeElement as HTMLElement).querySelectorAll('[aria-label]')].map((b) => b.getAttribute('aria-label') ?? '');
      const cells = labels.filter((l) => /^(Change role of|Role of|Change result types of|Result types of) /.test(l));
      expect(cells.length).toBeGreaterThan(0);
      for (const l of cells) expect(l).not.toMatch(/ of :|^(Role of|Result types of) $/);
      expect(cells.some((l) => l.includes('Ada Lovelace'))).toBe(true);
    });

    it('the progress column says it is not tracked yet, not "No results loaded yet"', async () => {
      const harness = await open('/assessors');
      await settle(harness);
      const text = (harness.routeNativeElement as HTMLElement).textContent ?? '';
      expect(text).not.toContain('No results loaded yet');
      expect(text).toContain('Not tracked yet');
    });
  });
});

import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { CatalogsApi } from '../../../core/api/catalogs-api';
import { UsersApi } from '../../../core/api/users-api';
import { UserSummary } from '../../../core/api/users.models';
import { ApiError } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { AssessorDrawer } from './assessor-drawer';
import { AssessorsStore } from './assessors-store';

// F-037 (QA Lead, prod 2-dic-2026): "I cannot select programs for an assessor (either if I select 4 programs or all)".

const PROGRAMS = Array.from({ length: 13 }, (_, i) => ({
  id: 436 + i,
  code: 'SP' + String(i + 1).padStart(2, '0'),
  name: 'Program ' + (i + 1),
}));

const ada: UserSummary = {
  id: 7,
  email: 'ada@cgiar.org',
  firstName: 'Ada',
  lastName: 'Lovelace',
  nickname: 'Assessor AL',
  accountType: 'sso',
  status: 'active',
  lastSignInAt: '2026-11-20T11:00:00Z',
  invitation: 'none',
  roles: [{ role: 'ASSESSOR', resultTypes: ['kp'] }],
  programs: 'all',
  exclusions: [],
};

describe('AssessorDrawer science programs (F-037)', () => {
  let replace: ReturnType<typeof vi.fn>;
  let create: ReturnType<typeof vi.fn>;

  beforeAll(() => {
    Element.prototype.scrollIntoView ??= () => undefined;
  });

  afterEach(() => document.querySelectorAll('.cdk-overlay-container').forEach((n) => (n.innerHTML = '')));

  async function settle(fixture: { whenStable(): Promise<unknown> }) {
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 30));
    await fixture.whenStable();
  }

  async function render(user: UserSummary, mode: 'edit' | 'new' = 'edit', programsDown = false) {
    replace = vi.fn((_id: number, body: { programs: unknown }) => of({ ...user, programs: body.programs, exclusionHistory: [] }));
    create = vi.fn((body: object) => of({ ...user, ...body, id: 8, exclusionHistory: [] }));
    TestBed.configureTestingModule({
      providers: [
        AssessorsStore,
        { provide: UsersApi, useValue: { listAll: () => of([user]), replace, create } },
        {
          provide: CatalogsApi,
          useValue: {
            resultTypes: () => of([{ key: 'kp', name: 'Knowledge product' }]),
            sciencePrograms: () => (programsDown ? throwError(() => new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'Down.' })) : of(PROGRAMS)),
          },
        },
        { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn() } },
      ],
    });
    await TestBed.inject(AssessorsStore).load();
    const fixture = TestBed.createComponent(AssessorDrawer);
    fixture.componentRef.setInput('session', { mode, id: mode === 'edit' ? '7' : null, confirmRemove: false, seq: 1 });
    fixture.componentRef.setInput('open', true);
    fixture.autoDetectChanges();
    await settle(fixture);
    return fixture;
  }

  const trigger = () =>
    [...document.querySelectorAll<HTMLButtonElement>('qa-multi-select button')].find((b) =>
      b.getAttribute('aria-label')?.startsWith('Science programs:'),
    )!;
  const option = (code: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] [role="checkbox"]')].find((b) => b.textContent?.includes(code))!;
  const button = (text: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text)!;

  it('saves the four programs picked', async () => {
    const fixture = await render(ada);
    trigger().click();
    await settle(fixture);
    for (const code of ['SP01', 'SP03', 'SP05', 'SP07']) {
      option(code).click();
      await settle(fixture);
    }
    expect(trigger().textContent).toContain('4 selected');
    button('Save changes').click();
    await settle(fixture);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace.mock.calls[0][1].programs).toEqual([436, 438, 440, 442]);
  });

  it('saves "Select all" as every program', async () => {
    const fixture = await render(ada);
    trigger().click();
    await settle(fixture);
    button('Select all').click();
    await settle(fixture);
    button('Save changes').click();
    await settle(fixture);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it('saves four programs for an assessor with Reporting blocks and a scope already set', async () => {
    const fixture = await render({
      ...ada,
      roles: [{ role: 'ASSESSOR', resultTypes: 'all' }],
      programs: [437],
      exclusions: [
        { id: 1, programId: 436, origin: 'reporting', reason: null, since: '2026-11-01T00:00:00Z' },
        { id: 2, programId: 999, origin: 'reporting', reason: null, since: '2026-11-01T00:00:00Z' },
      ],
    });
    trigger().click();
    await settle(fixture);
    for (const code of ['SP03', 'SP05', 'SP07']) {
      option(code).click();
      await settle(fixture);
    }
    button('Save changes').click();
    await settle(fixture);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace.mock.calls[0][1].programs).toEqual([437, 438, 440, 442]);
  });

  it('invites with four programs', async () => {
    const fixture = await render(ada, 'new');
    const type = (id: string, value: string) => {
      const el = document.querySelector<HTMLInputElement>('#assessor-drawer-' + id)!;
      el.value = value;
      el.dispatchEvent(new Event('input'));
    };
    type('first-name', 'Grace');
    type('last-name', 'Hopper');
    type('email', 'grace@cgiar.org');
    await settle(fixture);
    [...document.querySelectorAll<HTMLButtonElement>('qa-multi-select button')].find((b) => b.getAttribute('aria-label')?.startsWith('Assessor on:'))!.click();
    await settle(fixture);
    option('Knowledge product').click();
    await settle(fixture);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle(fixture);
    trigger().click();
    await settle(fixture);
    for (const code of ['SP01', 'SP02', 'SP03', 'SP04']) {
      option(code).click();
      await settle(fixture);
    }
    button('Send invitation').click();
    await settle(fixture);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].programs).toEqual([436, 437, 438, 439]);
  });

  // Santi (prod 2-dic-2026, Lea Lamotte): saved ids from TEST CLARISA (449–453) were sent back on every
  // save and the server refused them, but they were not options, so nobody could uncheck them.
  it('a saved program CLARISA no longer lists is an option with a note and can be unchecked', async () => {
    const fixture = await render({ ...ada, programs: [436, 449] });
    trigger().click();
    await settle(fixture);
    const stale = option('#449');
    expect(stale).toBeTruthy();
    expect(stale.textContent).toContain('No longer in CLARISA');
    stale.click();
    await settle(fixture);
    button('Save changes').click();
    await settle(fixture);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace.mock.calls[0][1].programs).toEqual([436]);
  });

  it('"Clear all" also clears saved programs CLARISA no longer lists', async () => {
    const fixture = await render({ ...ada, programs: [449, 450] });
    trigger().click();
    await settle(fixture);
    button('Clear all').click();
    await settle(fixture);
    button('Save changes').click();
    await settle(fixture);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace.mock.calls[0][1].programs).toBe('all');
  });

  it('a saved conflict block on a program CLARISA no longer lists says so', async () => {
    await render({
      ...ada,
      exclusions: [{ id: 3, programId: 451, origin: 'manual', reason: 'Worked on it', since: '2026-11-01T00:00:00Z' }],
    });
    const row = [...document.querySelectorAll('span')].find((s) => s.textContent?.trim() === '#451')!.parentElement!;
    expect(row.textContent).toContain('No longer in CLARISA');
  });

  it('programs down (CLARISA 503): the picker is off and says why, instead of opening an empty list', async () => {
    await render(ada, 'edit', true);
    expect(trigger().disabled).toBe(true);
    expect(document.body.textContent).toContain('Science programs could not load right now');
  });
});

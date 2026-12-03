import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { CatalogsApi } from '../../../core/api/catalogs-api';
import { UsersApi } from '../../../core/api/users-api';
import { UserSummary } from '../../../core/api/users.models';
import { ApiError } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { WriteEvents } from '../../../core/http/write-events';
import { AssessorsStore, PersonInput } from './assessors-store';

const u = (over: Partial<UserSummary> = {}): UserSummary => ({
  id: 7,
  email: 'ada@cgiar.org',
  firstName: 'Ada',
  lastName: 'Lovelace',
  nickname: 'Assessor AL',
  accountType: 'sso',
  status: 'active',
  lastSignInAt: null,
  invitation: 'none',
  roles: [{ role: 'ASSESSOR', resultTypes: ['kp'] }],
  programs: 'all',
  exclusions: [],
  ...over,
});
const detail = (over: Partial<UserSummary> = {}) => ({ ...u(over), exclusionHistory: [] });

const input = (over: Partial<PersonInput> = {}): PersonInput => ({
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'ada@cgiar.org',
  nick: 'Assessor AL',
  role: 'Assessor',
  assessTypes: ['Knowledge product'],
  leadTypes: [],
  programs: [],
  blocked: [],
  ...over,
});

describe('AssessorsStore', () => {
  let users: Record<string, ReturnType<typeof vi.fn>>;
  let store: AssessorsStore;

  beforeEach(async () => {
    users = {
      listAll: vi.fn(() => of([u()])),
      create: vi.fn(() => of(detail({ id: 8, email: 'bo@x.org', accountType: 'custom', invitation: 'sent' }))),
      edit: vi.fn(() => of(detail({ nickname: 'New' }))),
      replace: vi.fn(() => of(detail({ nickname: 'New' }))),
      setRoles: vi.fn(() => of(detail())),
      setPrograms: vi.fn(() => of(detail())),
      addExclusion: vi.fn(() => of(detail())),
      removeExclusion: vi.fn(() => of(detail())),
      deactivate: vi.fn(() => of(detail({ status: 'inactive' }))),
    };
    TestBed.configureTestingModule({
      providers: [
        AssessorsStore,
        { provide: UsersApi, useValue: users },
        {
          provide: CatalogsApi,
          useValue: {
            resultTypes: () => of([{ key: 'kp', name: 'Knowledge product' }, { key: 'pc', name: 'Policy change' }]),
            sciencePrograms: () => of([{ id: 441, code: 'SP01', name: 'Breeding' }]),
          },
        },
        { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn() } },
      ],
    });
    store = TestBed.inject(AssessorsStore);
    await store.load();
  });

  it('loads catalogs and the whole team', () => {
    expect(store.state()).toBe('ready');
    expect(store.typeNames()).toEqual(['Knowledge product', 'Policy change']);
    expect(store.team().map((m) => m.name)).toEqual(['Ada Lovelace']);
  });

  it('programs down (CLARISA 503): the team still loads, only programs are flagged missing', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        AssessorsStore,
        { provide: UsersApi, useValue: users },
        {
          provide: CatalogsApi,
          useValue: {
            resultTypes: () => of([{ key: 'kp', name: 'Knowledge product' }]),
            sciencePrograms: () => throwError(() => new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'Down.' })),
          },
        },
        { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn() } },
      ],
    });
    const s2 = TestBed.inject(AssessorsStore);
    await s2.load();
    expect(s2.state()).toBe('ready');
    expect(s2.missingCatalogs()).toEqual(['programs']);
    expect(s2.team().length).toBe(1);
  });

  it('a failed load shows the server message and can be retried', async () => {
    users['listAll'].mockReturnValueOnce(throwError(() => new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'CLARISA is down.' })));
    await store.load();
    expect(store.state()).toBe('error');
    expect(store.loadError()).toBe('CLARISA is down.');
  });

  it('invite sends names apart, account type by email and mapped roles, then adds the row', async () => {
    const outcome = await store.invite(input({ email: 'bo@x.org', firstName: 'Bo', lastName: 'Li', nick: 'BL', programs: ['SP01'] }));
    expect(outcome).toEqual({ ok: true });
    expect(users['create']).toHaveBeenCalledWith(
      expect.objectContaining({
        firstName: 'Bo',
        lastName: 'Li',
        accountType: 'custom',
        roles: [{ role: 'ASSESSOR', resultTypes: ['kp'] }],
        programs: [441],
        exclusions: [],
      }),
    );
    expect(store.team().length).toBe(2);
  });

  it('a taken nickname comes back on the nickname field', async () => {
    users['create'].mockReturnValueOnce(throwError(() => new ApiError({ status: 409, code: 'USERS_NICKNAME_TAKEN', message: 'That nickname is taken.' })));
    expect(await store.invite(input())).toEqual({ ok: false, message: 'That nickname is taken.', field: 'nick' });
  });

  it('a retry after a lost answer that says "email taken" counts as created and reloads', async () => {
    users['create']
      .mockReturnValueOnce(throwError(() => new ApiError({ status: 0, code: 'CLIENT_NETWORK_ERROR', message: 'Offline.' })))
      .mockReturnValueOnce(throwError(() => new ApiError({ status: 409, code: 'USERS_EMAIL_TAKEN', message: 'Taken.' })));
    expect((await store.invite(input({ email: 'bo@x.org' }))).ok).toBe(false);
    expect(await store.invite(input({ email: 'bo@x.org' }))).toEqual({ ok: true });
    expect(users['listAll']).toHaveBeenCalledTimes(2);
  });

  it('"email taken" without a lost answer before is a real conflict on the email field', async () => {
    users['create'].mockReturnValueOnce(throwError(() => new ApiError({ status: 409, code: 'USERS_EMAIL_TAKEN', message: 'Taken.' })));
    expect(await store.invite(input())).toEqual({ ok: false, message: 'Taken.', field: 'email' });
  });

  it('edit saves the whole person in ONE PUT; a refusal changes nothing on the row', async () => {
    users['replace'].mockReturnValueOnce(throwError(() => new ApiError({ status: 409, code: 'USERS_ROLE_CONFLICT', message: 'Conflict.' })));
    const outcome = await store.edit('7', input({ nick: 'New', assessTypes: ['Policy change'], programs: ['SP01'] }));
    expect(users['replace']).toHaveBeenCalledOnce();
    expect(users['replace'].mock.calls[0][1]).toEqual({
      nickname: 'New',
      roles: [{ role: 'ASSESSOR', resultTypes: ['pc'] }],
      programs: [441],
      exclusions: [],
    });
    for (const k of ['edit', 'setRoles', 'setPrograms', 'addExclusion', 'removeExclusion']) expect(users[k]).not.toHaveBeenCalled();
    expect(outcome).toEqual({ ok: false, message: 'Conflict.', field: 'types' });
    expect(store.team()[0].nick).toBe('Assessor AL');
  });

  it('only the nickname of a Lead assessor with other roles changes: the server grants go back untouched', async () => {
    users['listAll'].mockReturnValueOnce(of([u({ roles: [{ role: 'LEAD_ASSESSOR', resultTypes: 'all' }, { role: 'TPB' }] })]));
    await store.load();
    await store.edit('7', input({ role: 'Lead assessor', assessTypes: [], leadTypes: ['Knowledge product', 'Policy change'], nick: 'New' }));
    expect(users['replace'].mock.calls[0][1].roles).toEqual([{ role: 'LEAD_ASSESSOR', resultTypes: 'all' }, { role: 'TPB' }]);
  });

  it('blocking their only program is refused instead of widening to all programs', async () => {
    users['listAll'].mockReturnValueOnce(of([u({ programs: [441] })]));
    await store.load();
    const outcome = await store.edit('7', input({ programs: [], blocked: [{ code: 'SP01', reason: 'Co-author' }] }));
    expect(outcome).toMatchObject({ ok: false, field: 'programs' });
    expect(users['replace']).not.toHaveBeenCalled();
  });

  it('reporting exclusions are never sent; manual ones are the complete set', async () => {
    users['listAll'].mockReturnValueOnce(
      of([u({ programs: 'all', exclusions: [{ id: 5, programId: 441, origin: 'reporting', reason: null, since: '2026-02-12T00:00:00Z' }] })]),
    );
    await store.load();
    await store.edit('7', input({ nick: 'New', blocked: [{ code: 'SP01', reason: '', id: 5 }] }));
    expect(users['replace'].mock.calls[0][1].exclusions).toEqual([]);
  });

  it('F-037: result types down (Reporting 503) and an Assessor on "all" types: picking programs still saves, grants untouched', async () => {
    TestBed.resetTestingModule();
    users['listAll'].mockReturnValue(of([u({ roles: [{ role: 'ASSESSOR', resultTypes: 'all' }] })]));
    TestBed.configureTestingModule({
      providers: [
        AssessorsStore,
        { provide: UsersApi, useValue: users },
        {
          provide: CatalogsApi,
          useValue: {
            resultTypes: () => throwError(() => new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'Down.' })),
            sciencePrograms: () =>
              of([
                { id: 436, code: 'SP01', name: 'Breeding' },
                { id: 437, code: 'SP02', name: 'Farming' },
                { id: 438, code: 'SP03', name: 'Foods' },
                { id: 439, code: 'SP04', name: 'Landscapes' },
              ]),
          },
        },
        { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn() } },
      ],
    });
    const s2 = TestBed.inject(AssessorsStore);
    await s2.load();
    expect(s2.missingCatalogs()).toEqual(['types']);
    const m = s2.team()[0];
    const outcome = await s2.edit('7', input({ assessTypes: m.assessTypes, leadTypes: m.leadTypes, programs: ['SP01', 'SP02', 'SP03', 'SP04'] }));
    expect(outcome).toEqual({ ok: true });
    expect(users['replace']).toHaveBeenCalledTimes(1);
    const body = users['replace'].mock.calls[0][1];
    expect(body.programs).toEqual([436, 437, 438, 439]);
    expect(body.roles).toEqual([{ role: 'ASSESSOR', resultTypes: 'all' }]);
  });

  it('an assessor without result types is refused (it would revoke every grant)', async () => {
    expect(await store.invite(input({ assessTypes: [] }))).toMatchObject({ ok: false, field: 'types' });
    expect(await store.edit('7', input({ assessTypes: [] }))).toMatchObject({ ok: false, field: 'types' });
    expect(await store.invite(input({ role: 'Lead assessor', assessTypes: [] }))).toMatchObject({ ok: false, field: 'types' });
    await store.setTypes('7', [], []);
    expect(users['setRoles']).not.toHaveBeenCalled();
    expect(users['replace']).not.toHaveBeenCalled();
  });

  it('a gateway timeout (504 without envelope) on invite also counts as a lost answer', async () => {
    users['create']
      .mockReturnValueOnce(throwError(() => new ApiError({ status: 504, code: 'CLIENT_UNEXPECTED_RESPONSE', message: 'x' })))
      .mockReturnValueOnce(throwError(() => new ApiError({ status: 409, code: 'USERS_EMAIL_TAKEN', message: 'Taken.' })));
    await store.invite(input({ email: 'bo@x.org' }));
    expect(await store.invite(input({ email: 'bo@x.org' }))).toEqual({ ok: true });
  });

  it('two quick inline type changes: the second waits for the first (no lost update)', async () => {
    let release!: () => void;
    users['setRoles'].mockReturnValueOnce(
      new (await import('rxjs')).Observable((sub) => {
        release = () => {
          sub.next(detail({ roles: [{ role: 'ASSESSOR', resultTypes: ['kp', 'pc'] }] }));
          sub.complete();
        };
      }),
    );
    const first = store.setTypes('7', ['Knowledge product', 'Policy change'], []);
    expect(store.isBusy('7')).toBe(true);
    await store.setTypes('7', ['Knowledge product'], []);
    expect(users['setRoles']).toHaveBeenCalledOnce();
    release();
    await first;
    expect(store.isBusy('7')).toBe(false);
  });

  it('a person who never signed in can have their name fixed: only the changed names are sent, trimmed', async () => {
    await store.edit('7', input({ lastName: '  Byron ' }));
    expect(users['replace']).toHaveBeenCalledOnce();
    const body = users['replace'].mock.calls[0][1];
    expect(body.lastName).toBe('Byron');
    expect(body).not.toHaveProperty('firstName');
    expect(body).not.toHaveProperty('nickname');
  });

  it('after the first sign-in the names are locked: a name in the form is never sent', async () => {
    users['listAll'].mockReturnValueOnce(of([u({ lastSignInAt: '2026-10-20T10:00:00Z' })]));
    await store.load();
    await store.edit('7', input({ firstName: 'Augusta', lastName: 'King' }));
    expect(users['replace']).not.toHaveBeenCalled();
  });

  it('"name locked" (they signed in meanwhile) comes back on the first name field', async () => {
    users['replace'].mockReturnValueOnce(throwError(() => new ApiError({ status: 409, code: 'USERS_NAME_LOCKED', message: 'Locked.' })));
    expect(await store.edit('7', input({ firstName: 'Augusta' }))).toEqual({ ok: false, message: 'Locked.', field: 'firstName' });
  });

  it('"last admin" comes back on the role field with the server message', async () => {
    users['listAll'].mockReturnValueOnce(of([u({ roles: [{ role: 'ADMIN' }] })]));
    await store.load();
    users['replace'].mockReturnValueOnce(
      throwError(() => new ApiError({ status: 409, code: 'USERS_LAST_ADMIN', message: 'QA needs at least one admin.' })),
    );
    expect(await store.edit('7', input({ role: 'Assessor', assessTypes: ['Knowledge product'] }))).toEqual({
      ok: false,
      message: 'QA needs at least one admin.',
      field: 'role',
    });
    expect(store.team()[0].role).toBe('QA lead');
  });

  it('resend invitation: one call, a success toast with the email; a refusal shows the server message', async () => {
    const toasts = TestBed.inject(Toasts) as unknown as Record<string, ReturnType<typeof vi.fn>>;
    users['resendInvitation'] = vi.fn(() => of(detail({ accountType: 'custom', invitation: 'sent' })));
    await store.resendInvitation('7');
    expect(users['resendInvitation']).toHaveBeenCalledOnce();
    expect(toasts['success']).toHaveBeenCalledWith('Invitation sent again to ada@cgiar.org.');
    users['resendInvitation'].mockReturnValueOnce(
      throwError(() => new ApiError({ status: 409, code: 'USERS_INVITATION_NOT_APPLICABLE', message: 'They already signed in.' })),
    );
    await store.resendInvitation('7');
    expect(toasts['error']).toHaveBeenCalledWith('They already signed in.');
  });

  it('P2-4107: invite as Assessor on some types and Lead on others sends both grants', async () => {
    await store.invite(input({ email: 'bo@x.org', assessTypes: ['Knowledge product'], leadTypes: ['Policy change'] }));
    expect(users['create'].mock.calls[0][0].roles).toEqual([
      { role: 'ASSESSOR', resultTypes: ['kp'] },
      { role: 'LEAD_ASSESSOR', resultTypes: ['pc'] },
    ]);
  });

  it('P2-4107: the same type in both roles is refused on the types field before any call', async () => {
    const both = input({ assessTypes: ['Knowledge product', 'Policy change'], leadTypes: ['Policy change'] });
    expect(await store.invite(both)).toMatchObject({ ok: false, field: 'types' });
    expect(await store.edit('7', both)).toMatchObject({ ok: false, field: 'types' });
    expect(users['create']).not.toHaveBeenCalled();
    expect(users['replace']).not.toHaveBeenCalled();
  });

  it('P2-4107: "Select all" on the lead side sends Lead on "all"', async () => {
    await store.edit('7', input({ role: 'Lead assessor', assessTypes: [], leadTypes: ['Knowledge product', 'Policy change'] }));
    expect(users['replace'].mock.calls[0][1].roles).toEqual([{ role: 'LEAD_ASSESSOR', resultTypes: 'all' }]);
  });

  it('P2-4107: editing a mixed user (Assessor on KP, Lead on PC) and only the nickname keeps both grants', async () => {
    const mixed = [{ role: 'ASSESSOR', resultTypes: ['kp'] }, { role: 'LEAD_ASSESSOR', resultTypes: ['pc'] }];
    users['listAll'].mockReturnValueOnce(of([u({ roles: mixed })]));
    await store.load();
    const m = store.team()[0];
    expect(m).toMatchObject({ role: 'Assessor', assessTypes: ['Knowledge product'], leadTypes: ['Policy change'] });
    await store.edit('7', input({ nick: 'New', role: m.role, assessTypes: m.assessTypes, leadTypes: m.leadTypes }));
    expect(users['replace'].mock.calls[0][1].roles).toEqual(mixed);
  });

  it('P2-4107: changing the role to Lead assessor from the list keeps their types (never "all")', async () => {
    users['listAll'].mockReturnValueOnce(of([u({ roles: [{ role: 'ASSESSOR', resultTypes: ['kp'] }] })]));
    await store.load();
    await store.setRole('7', 'Lead assessor');
    expect(users['setRoles'].mock.calls[0][1]).toEqual([{ role: 'LEAD_ASSESSOR', resultTypes: ['kp'] }]);
  });

  it('P2-4107: Lead assessor without result types from the list sends nothing (the drawer opens instead)', async () => {
    users['listAll'].mockReturnValueOnce(of([u({ roles: [{ role: 'TPB' }] })]));
    await store.load();
    await store.setRole('7', 'Lead assessor');
    expect(users['setRoles']).not.toHaveBeenCalled();
  });

  it('P2-4107: the server refusing an overlap (409 ROLE_CONFLICT) lands on the result types field', async () => {
    users['replace'].mockReturnValueOnce(
      throwError(() => new ApiError({ status: 409, code: 'USERS_ROLE_CONFLICT', message: 'Not both on one type.' })),
    );
    expect(await store.edit('7', input({ leadTypes: ['Policy change'] }))).toEqual({ ok: false, message: 'Not both on one type.', field: 'types' });
  });

  it('nothing changed: no call at all', async () => {
    await store.edit('7', input());
    for (const fn of Object.values(users)) if (fn !== users['listAll']) expect(fn).not.toHaveBeenCalled();
  });

  it('bring back tapped twice fast: one request and one row (BUG-4, no duplicate person)', async () => {
    users['activate'] = vi.fn(() => of(detail({ status: 'active' })));
    await store.deactivate('7');
    expect(store.team().length).toBe(0);
    // "Bring back" lives in the removed list, loaded on its own.
    users['listAll'].mockImplementation(() => of([u({ status: 'inactive' })]));
    await store.loadRemoved();

    await Promise.all([store.activate('7'), store.activate('7')]);

    expect(users['activate']).toHaveBeenCalledTimes(1);
    expect(store.team().map((m) => m.id)).toEqual(['7']);
  });

  it('remove = deactivate; the person leaves the team list', async () => {
    expect(await store.deactivate('7')).toEqual({ ok: true });
    expect(store.team().length).toBe(0);
  });

  it('reloads in place after the unsent queue replays a team change (no skeleton); not for other areas', async () => {
    const seen: string[] = [];
    users['listAll'].mockClear();
    users['listAll'].mockImplementation(() => {
      seen.push(store.state());
      return of([u({ status: 'inactive' })]);
    });
    const events = TestBed.inject(WriteEvents);
    events.recordReplay('PATCH', 'https://api.test/api/v1/timelines/3');
    TestBed.tick();
    TestBed.tick();
    expect(users['listAll']).not.toHaveBeenCalled();

    events.recordReplay('POST', 'https://api.test/api/v1/users/7/deactivate');
    TestBed.tick();
    TestBed.tick();
    await Promise.resolve();
    expect(users['listAll']).toHaveBeenCalledOnce();
    expect(seen).toEqual(['ready']);
    expect(store.state()).toBe('ready');
  });

  it('a quiet reload that saw a write move paints nothing and runs again once the app is idle', async () => {
    const flush = async () => {
      for (let i = 0; i < 10; i++) await Promise.resolve();
    };
    const events = TestBed.inject(WriteEvents);
    let reads = 0;
    users['listAll'].mockImplementation(() => {
      reads++;
      // An inline save starts while the first reload reads the team.
      if (reads === 1) events.writeStarted();
      return of([u({ nickname: reads === 1 ? 'Read before the save' : 'After the save' })]);
    });
    events.recordReplay('POST', 'https://api.test/api/v1/users/7/deactivate');
    TestBed.tick();
    TestBed.tick();
    await flush();
    expect(store.team()[0].nick).toBe('Assessor AL');

    events.writeEnded();
    TestBed.tick();
    TestBed.tick();
    await flush();
    expect(reads).toBe(2);
    expect(store.team()[0].nick).toBe('After the save');
  });
});

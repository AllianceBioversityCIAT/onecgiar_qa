import { QA_STATUSES, WorklistRow, WorklistTimeline } from '../../../core/api/assessment.models';
import { STATUS_CLASSES, STATUS_LABELS, earlyOpenText, leadUnsentText, roundTwoWaitingText, readOnlyReasonOf, readOnlyText, timelineOptions, toRowVm } from './results.mapper';

const row = (patch: Partial<WorklistRow> = {}): WorklistRow => ({
  membershipId: 1,
  resultCode: 9890,
  title: 'Improved bean varieties',
  updated: false,
  program: { id: 7, code: 'SP02', name: 'Breeding for Tomorrow' },
  resultType: { key: 'innovation_development', label: 'Innovation development' },
  comments: 2,
  answeredBySp: 0,
  assessedBy: [],
  status: 'pending',
  canOpen: true,
  readOnlyReason: null,
  ...patch,
});

const timeline = (patch: Partial<WorklistTimeline> = {}): WorklistTimeline => ({
  id: 29,
  name: 'Main 2026',
  kind: 'official',
  roles: ['ASSESSOR'],
  step: { position: 1, name: 'Assessment', opensAt: '2026-11-01T09:00', closesAt: '2026-11-30T18:00', state: 'in_progress' },
  ...patch,
});

describe('results.mapper', () => {
  it('Léa 2.7: the row says "lead" only when the caller holds a Lead assignment on its result type', () => {
    const lead = [{ role: 'LEAD_ASSESSOR' as const, resultTypeKey: 'innovation_development' }];
    expect(toRowVm(row(), false, lead).lead).toBe(true);
    expect(toRowVm(row(), false, [{ role: 'LEAD_ASSESSOR', resultTypeKey: 'policy_change' }]).lead).toBe(false);
    expect(toRowVm(row(), false, [{ role: 'ASSESSOR', resultTypeKey: 'innovation_development' }]).lead).toBe(false);
    expect(toRowVm(row()).lead).toBe(false);
  });

  it('LWC-R-6: the row carries the Lead block as sent; a missing block (older server) is null, never zeros', () => {
    const block = { disagreed: 2, acceptedUnchanged: 1, acceptedChanged: 0 };
    expect(toRowVm(row({ leadPending: block })).leadPending).toEqual(block);
    expect(toRowVm(row({ leadPending: { disagreed: 0, acceptedUnchanged: 0, acceptedChanged: 0 } })).leadPending).toEqual({ disagreed: 0, acceptedUnchanged: 0, acceptedChanged: 0 });
    expect(toRowVm(row()).leadPending).toBeNull();
  });

  it('not_finished: label "Not finished in round 1" and its own red pill (FR-9)', () => {
    expect(STATUS_LABELS.not_finished).toBe('Not finished in round 1');
    expect(toRowVm(row({ status: 'not_finished' }))).toMatchObject({ statusLabel: 'Not finished in round 1', statusClass: STATUS_CLASSES.not_finished });
    expect(STATUS_CLASSES.not_finished).toContain('qa-tag--danger');
    expect(STATUS_CLASSES.not_finished).not.toBe(STATUS_CLASSES.pending);
  });

  it('several reviewers read "A, B" in the order the server sends them, in first-action order (FR-5)', () => {
    const a = { id: 1, nickname: 'ana' };
    const b = { id: 2, nickname: 'ben' };
    expect(toRowVm(row({ assessedBy: [a, b] })).meta).toBe('SP02 · ana, ben');
    expect(toRowVm(row({ assessedBy: [b, a] })).meta).toBe('SP02 · ben, ana');
    expect(toRowVm(row({ assessedBy: [{ id: 4, nickname: 'jd', admin: true }, a] })).meta).toBe('SP02 · Admin · jd, ana');
  });

  it('every one of the 11 statuses has its FR-5 label and a pill class', () => {
    for (const status of QA_STATUSES) {
      const vm = toRowVm(row({ status }));
      expect(vm.statusLabel).toBe(STATUS_LABELS[status]);
      expect(vm.statusClass).toBe(STATUS_CLASSES[status]);
    }
    expect(STATUS_LABELS.quality_assessed).toBe('Quality Assessed');
    // F-034: finished by the assessor, step 2 not started yet; its own tint, not Returned to program's.
    expect(STATUS_LABELS.assessed).toBe('Assessed');
    expect(STATUS_CLASSES.assessed).not.toBe(STATUS_CLASSES.returned_to_program);
    expect(toRowVm(row({ status: 'assessed', assessedBy: [{ id: 3, nickname: 'mchen' }] }))).toMatchObject({
      statusLabel: 'Assessed',
      meta: 'SP02 · mchen',
    });
    expect(STATUS_LABELS.pending_tpb_review).toBe('Pending for TPB review');
    // LRL-R-6: the two removed states have their own label and a neutral grey pill.
    expect(STATUS_LABELS.removed).toBe('Removed');
    expect(STATUS_LABELS.removed_not_submitted).toBe('Removed from QA process (Not submitted)');
    expect(toRowVm(row({ status: 'removed' })).statusClass).toContain('qa-tag--muted');
    expect(toRowVm(row({ status: 'removed_not_submitted' })).statusClass).toContain('qa-tag--muted');
  });

  it('meta is the program code, plus the nickname once assessed; "Assessor #<id>" when the assessor has none (F-055)', () => {
    expect(toRowVm(row()).meta).toBe('SP02');
    expect(toRowVm(row({ assessedBy: [{ id: 3, nickname: 'mchen' }] })).meta).toBe('SP02 · mchen');
    expect(toRowVm(row({ assessedBy: [{ id: 3, nickname: null }] })).meta).toBe('SP02 · Assessor #3');
    expect(toRowVm(row({ assessedBy: [{ id: 3, nickname: null }, { id: 4, nickname: 'mchen' }] })).meta).toBe('SP02 · Assessor #3, mchen');
    // admin/acts-as-reviewer: a QA Admin who finished it acting as a reviewer is named as the Admin.
    expect(toRowVm(row({ assessedBy: [{ id: 4, nickname: 'jd', admin: true }] })).meta).toBe('SP02 · Admin · jd');
  });

  it('keeps the open comments count, the Updated flag and the result type label; a missing title shows the code', () => {
    const vm = toRowVm(row({ updated: true, title: null }));
    expect(vm.comments).toBe(2);
    expect(vm.updated).toBe(true);
    expect(vm.type).toBe('Innovation development');
    expect(vm.title).toBe('9890');
  });

  it('keeps the comments the program answered (answeredBySp, P2-4134)', () => {
    expect(toRowVm(row({ comments: 3, answeredBySp: 2 })).answeredBySp).toBe(2);
  });

  describe('Knowledge Products: type and MELIA (Sara, 14-Dec)', () => {
    const kp = (value: WorklistRow['kp']) =>
      toRowVm(row({ resultType: { key: 'knowledge_product', label: 'Knowledge product' }, kp: value }));

    it('an older server (no kp field) and a result that is not a KP (kp null) show neither', () => {
      expect(toRowVm(row())).toMatchObject({ kpType: null, melia: false });
      expect(toRowVm(row({ kp: null }))).toMatchObject({ kpType: null, melia: false });
    });

    it('a KP carries its type; MELIA only when isMelia is true (false and null are not MELIA)', () => {
      expect(kp({ type: 'Journal Article', isMelia: true, group: 'Peer-reviewed' })).toMatchObject({ kpType: 'Journal Article', melia: true });
      expect(kp({ type: 'Working Paper', isMelia: false, group: null })).toMatchObject({ kpType: 'Working Paper', melia: false });
      expect(kp({ type: 'Book', isMelia: null, group: null })).toMatchObject({ kpType: 'Book', melia: false });
    });

    it('a KP whose type is unknown (null or blank) shows no type, and MELIA still shows', () => {
      expect(kp({ type: null, isMelia: true, group: null })).toMatchObject({ kpType: null, melia: true });
      expect(kp({ type: '   ', isMelia: false, group: null })).toMatchObject({ kpType: null, melia: false });
      expect(kp({ type: '  Report ', isMelia: false, group: null })).toMatchObject({ kpType: 'Report' });
    });

    it('the contract is not deployed yet: a type that is not text shows none instead of breaking the list', () => {
      const odd = { type: { id: 2, name: 'Journal Article' }, isMelia: 'yes', group: null } as unknown as WorklistRow['kp'];
      expect(kp(odd)).toMatchObject({ kpType: null, melia: false });
    });

    it('group is not shown (not on the row view)', () => {
      expect(Object.values(kp({ type: 'Brief', isMelia: false, group: 'Grey literature' }))).not.toContain('Grey literature');
    });
  });

  it('the code is text for the table and the link, the row id is the membership (one result can be listed twice)', () => {
    const vm = toRowVm(row({ membershipId: 41 }));
    expect(vm.code).toBe('9890');
    expect(vm.id).toBe(41);
  });

  describe('New / Updated result (MG, 14-Dec: Reporting is_replicated, as the old QA showed it)', () => {
    it('true reads "Updated result" and false "New result", each with its hint', () => {
      expect(toRowVm(row({ isReplicated: true }))).toMatchObject({ origin: { label: 'Updated result', hint: 'Updated from an earlier report' } });
      expect(toRowVm(row({ isReplicated: false }))).toMatchObject({ origin: { label: 'New result', hint: 'First time reported' } });
    });

    it('unknown (null), an older server (no field) or anything that is not a boolean shows nothing', () => {
      expect(toRowVm(row({ isReplicated: null }))).toMatchObject({ origin: null });
      expect(toRowVm(row())).toMatchObject({ origin: null });
      expect(toRowVm(row({ isReplicated: 'true' as unknown as boolean }))).toMatchObject({ origin: null });
    });

    it('is never the round-2 "Updated" flag (fields changed between rounds): each keeps its own value', () => {
      expect(toRowVm(row({ updated: true }))).toMatchObject({ updated: true, origin: null });
      expect(toRowVm(row({ updated: false, isReplicated: true }))).toMatchObject({ updated: false, origin: { label: 'Updated result' } });
    });
  });

  it('timeline picker: official first, step state as the tag, no "All timelines"', () => {
    const options = timelineOptions([
      timeline({ id: 30, name: 'Extra', kind: 'additional', step: null }),
      timeline(),
    ]);
    expect(options.map((o) => o.value)).toEqual(['29', '30']);
    expect(options[0]).toMatchObject({ group: 'Main batch', tag: 'Open' });
    expect(options[1]).toMatchObject({ group: 'Complementary batches', tag: undefined });
  });

  describe('timeline picker: every option says where the caller\'s step stands and when (Rome clock)', () => {
    const step = timeline().step!;
    const noteOf = (patch: Partial<WorklistTimeline>): string | undefined => timelineOptions([timeline(patch)])[0].description;

    it('open: when it closes', () => {
      expect(noteOf({})).toBe('Open · closes 30 Nov 2026, 18:00 CET (Rome)');
    });

    it('closed: when it closed', () => {
      expect(noteOf({ step: { ...step, state: 'closed', closesAt: '2026-11-05T23:59' } })).toBe('Closed 05 Nov 2026, 23:59 CET (Rome)');
    });

    it('upcoming: when it opens (CEST in summer)', () => {
      expect(noteOf({ step: { ...step, state: 'upcoming', opensAt: '2026-12-01T00:00' } })).toBe('Opens 01 Dec 2026, 00:00 CET (Rome)');
      expect(noteOf({ step: { ...step, state: 'upcoming', opensAt: '2027-07-06T14:00' } })).toBe('Opens 06 Jul 2027, 14:00 CEST (Rome)');
    });

    it('no step for the caller\'s role: no second line', () => {
      expect(noteOf({ step: null })).toBeUndefined();
    });

    it('a moment that is not `YYYY-MM-DDTHH:mm` invents no date: the state alone', () => {
      expect(noteOf({ step: { ...step, closesAt: '' } })).toBe('Open');
      expect(noteOf({ step: { ...step, state: 'closed', closesAt: 'soon' } })).toBe('Closed');
      expect(noteOf({ step: { ...step, state: 'upcoming', opensAt: '2026-02-30T10:00' } })).toBe('Upcoming');
    });

    it('the tag next to the chosen timeline stays the short state', () => {
      expect(timelineOptions([timeline()])[0].tag).toBe('Open');
    });
  });

  describe('timeline picker for an admin: the timeline\'s live step, not the next reviewer row (Cami, 16-Dec)', () => {
    const steps = [
      { position: 1, audience: 'ASSESSOR', name: 'Assessment', opensAt: '2026-12-01T09:00', closesAt: '2026-12-10T18:00', status: 'closed' },
      { position: 2, audience: 'SP', name: 'Programs', opensAt: '2026-12-11T09:00', closesAt: '2026-12-16T17:59', status: 'in_progress' },
      { position: 3, audience: 'LEAD_ASSESSOR', name: 'Lead', opensAt: '2026-12-17T00:00', closesAt: '2026-12-20T18:00', status: 'upcoming' },
    ] as unknown as WorklistTimeline['steps'];
    const step3 = { position: 3, name: 'Lead', opensAt: '2026-12-17T00:00', closesAt: '2026-12-20T18:00', state: 'upcoming' as const };

    it('admin: step 3 upcoming from the back, steps[] with step 2 open: the picker says step 2 is open', () => {
      const [o] = timelineOptions([timeline({ roles: ['ADMIN'], step: step3, steps })]);
      expect(o.tag).toBe('Open');
      expect(o.description).toBe('Open · closes 16 Dec 2026, 17:59 CET (Rome)');
    });

    it('admin, nothing open: the first upcoming step; all closed: the last', () => {
      const up = steps!.map((s) => (s.position === 2 ? { ...s, status: 'closed' as const } : s));
      expect(timelineOptions([timeline({ roles: ['ADMIN'], step: step3, steps: up })])[0]).toMatchObject({ tag: 'Upcoming', description: 'Opens 17 Dec 2026, 00:00 CET (Rome)' });
      const done = steps!.map((s) => ({ ...s, status: 'closed' as const }));
      expect(timelineOptions([timeline({ roles: ['ADMIN'], step: step3, steps: done })])[0]).toMatchObject({ tag: 'Closed', description: 'Closed 20 Dec 2026, 18:00 CET (Rome)' });
    });

    it('admin without steps[] (older server): keeps the step it was sent', () => {
      expect(timelineOptions([timeline({ roles: ['ADMIN'], step: step3 })])[0].tag).toBe('Upcoming');
    });

    it('a reviewer (not admin) keeps their own step', () => {
      const [o] = timelineOptions([timeline({ roles: ['LEAD_ASSESSOR'], step: step3, steps })]);
      expect(o.tag).toBe('Upcoming');
      expect(o.description).toBe('Opens 17 Dec 2026, 00:00 CET (Rome)');
    });

    it('an admin who is also a reviewer keeps their reviewer step', () => {
      expect(timelineOptions([timeline({ roles: ['ADMIN', 'LEAD_ASSESSOR'], step: step3, steps })])[0].tag).toBe('Upcoming');
    });
  });

  it('read-only reason from the timeline: admin only, no step, upcoming, closed; none when writable', () => {
    expect(readOnlyReasonOf(timeline(), true)).toBeNull();
    expect(readOnlyReasonOf(timeline({ roles: ['ADMIN'] }), false)).toBe('admin_read_only');
    expect(readOnlyReasonOf(timeline({ step: null }), false)).toBe('no_step');
    expect(readOnlyReasonOf(timeline({ step: { ...timeline().step!, state: 'upcoming' } }), false)).toBe('step_upcoming');
    expect(readOnlyReasonOf(timeline({ step: { ...timeline().step!, state: 'closed' } }), false)).toBe('step_closed');
    expect(readOnlyText(null)).toBeNull();
    expect(readOnlyText('step_closed')).toContain('closed');
  });

  it('banner copy is exact: admin (FR-4) and the other three unchanged', () => {
    expect(readOnlyText('admin_read_only')).toBe(
      'You are viewing this timeline as an admin: results open as Assessor (Lead Assessor in round 2). To only look, open a result and pick Read only in Act as.',
    );
    expect(readOnlyText('step_upcoming')).toBe('Your assessment step has not opened yet: results open read only until it does.');
    expect(readOnlyText('step_closed')).toBe('Your assessment step has closed: results open read only.');
    expect(readOnlyText('no_step')).toBe('This timeline has no step for your role: results open read only.');
  });

  describe('move-ahead-early (front contract § 4): results moved to the Lead / TPB step before it opens', () => {
    const upcoming = { ...timeline().step!, position: 3, name: 'Lead assessment', state: 'upcoming' as const, opensAt: '2026-12-20T09:00' };
    const early = (patch: Partial<WorklistTimeline> = {}) => timeline({ roles: ['LEAD_ASSESSOR'], step: upcoming, earlyOpen: true, ...patch });

    const moved = row({ membershipId: 2, round: 2, readOnlyReason: null });
    const waiting = row({ membershipId: 3, round: 2, readOnlyReason: 'step_upcoming' });
    const roundOneClosed = row({ membershipId: 4, round: 1, readOnlyReason: 'step_closed' });
    const SOME = 'Results moved ahead early can be assessed now; those marked read only open when your step does.';
    const NONE = 'Some results were moved ahead early, but none listed here can be assessed yet; those marked read only open when your step does.';

    it('a writable page on an early-open timeline has no read-only banner, it explains the early open instead', () => {
      expect(readOnlyReasonOf(early(), true)).toBeNull();
      expect(readOnlyText(readOnlyReasonOf(early(), true))).toBeNull();
      expect(earlyOpenText(early(), true, [waiting, moved])).toBe(SOME);
    });

    it('`writable` is per timeline, not per scope: with no workable row listed, the note claims none can be assessed', () => {
      // Every listed row still waits for the step: nothing here can be assessed.
      expect(earlyOpenText(early(), true, [waiting, waiting])).toBe(NONE);
      // Nothing listed (empty scope, or the filters hide everything): no claim that any can be assessed.
      expect(earlyOpenText(early(), true, [])).toBe(NONE);
      // F-036: a Lead's round-1 rows (step_closed) are not workable either, and carry no read-only mark.
      expect(earlyOpenText(early(), true, [roundOneClosed, waiting])).toBe(NONE);
      expect(earlyOpenText(early(), true, [roundOneClosed, moved, waiting])).toBe(SOME);
    });

    it('the note never promises that a closed step opens later: only rows marked read only (step_upcoming) do', () => {
      for (const note of [SOME, NONE]) {
        expect(note).not.toMatch(/the rest open|yours open/);
        expect(note).toContain('those marked read only open when your step does');
      }
      // The mark goes on step_upcoming rows only, never on a round-1 row whose step closed.
      expect(toRowVm(roundOneClosed, true).lockedNote).toBeNull();
      expect(toRowVm(waiting, true).lockedNote).toBe('Read only until your step opens');
    });

    it('no early note without earlyOpen, without an upcoming step, or when the server says the page is not writable', () => {
      expect(earlyOpenText(timeline({ step: upcoming }), true, [moved])).toBeNull();
      expect(earlyOpenText(early({ step: { ...upcoming, state: 'in_progress' } }), true, [moved])).toBeNull();
      expect(earlyOpenText(early({ step: null }), true, [moved])).toBeNull();
      expect(earlyOpenText(null, true, [moved])).toBeNull();
      // Not writable (a role the server does not open early): the step-upcoming banner stays, no early note.
      expect(earlyOpenText(early(), false, [moved])).toBeNull();
      expect(readOnlyReasonOf(early(), false)).toBe('step_upcoming');
    });

    describe('only a role with early opening (LEAD_ASSESSOR, TPB: server role-steps.ts) reads "Open early"', () => {
      const at = (position: number, state: 'upcoming' | 'in_progress' | 'closed' = 'upcoming') => ({
        ...upcoming,
        position,
        name: `Step ${position}`,
        state,
      });
      const tagOf = (t: WorklistTimeline) => timelineOptions([t])[0].tag;

      it('PPU only: step 5 upcoming on an early-open timeline is "Upcoming", with when it opens, and no early note', () => {
        const ppu = early({ roles: ['PPU'], step: at(5), roleSteps: [{ role: 'PPU', ...at(5) }] });
        expect(tagOf(ppu)).toBe('Upcoming');
        expect(timelineOptions([ppu])[0].description).toBe('Opens 20 Dec 2026, 09:00 CET (Rome)');
        expect(earlyOpenText(ppu, true, [moved])).toBeNull();
      });

      it('Admin only (no reviewer role): the live step 3 upcoming reads "Open early" with its real date (Santi, 15-Dec); the page stays read only', () => {
        const admin = early({ roles: ['ADMIN'], step: at(3), roleSteps: [] });
        expect(tagOf(admin)).toBe('Open early');
        expect(timelineOptions([admin])[0].description).toBe('Open early · step opens 20 Dec 2026, 09:00 CET (Rome)');
        expect(tagOf(early({ roles: ['ADMIN'], step: at(3), roleSteps: [], earlyOpen: false }))).toBe('Upcoming');
        expect(earlyOpenText(admin, true, [moved])).toBeNull();
      });

      it('Assessor only on a paused timeline (every step upcoming): "Upcoming"', () => {
        const assessor = early({ roles: ['ASSESSOR'], step: at(1), roleSteps: [{ role: 'ASSESSOR', ...at(1) }] });
        expect(tagOf(assessor)).toBe('Upcoming');
        expect(earlyOpenText(assessor, true, [moved])).toBeNull();
      });

      it('Lead (step 1 closed as Assessor, step 3 upcoming as Lead): "Open early"', () => {
        const lead = early({
          roles: ['ASSESSOR', 'LEAD_ASSESSOR'],
          step: at(3),
          roleSteps: [{ role: 'ASSESSOR', ...at(1, 'closed') }, { role: 'LEAD_ASSESSOR', ...at(3) }],
        });
        expect(tagOf(lead)).toBe('Open early');
        expect(earlyOpenText(lead, true, [moved])).toBe(SOME);
      });

      it('TPB (step 4 upcoming): "Open early"', () => {
        const tpb = early({ roles: ['TPB'], step: at(4), roleSteps: [{ role: 'TPB', ...at(4) }] });
        expect(tagOf(tpb)).toBe('Open early');
        expect(earlyOpenText(tpb, true, [moved])).toBe(SOME);
      });

      it('the step in force must be the early role\'s own step: a Lead whose upcoming step in force is another role\'s is "Upcoming"', () => {
        const lead = early({
          roles: ['ASSESSOR', 'LEAD_ASSESSOR'],
          step: at(1),
          roleSteps: [{ role: 'ASSESSOR', ...at(1) }, { role: 'LEAD_ASSESSOR', ...at(3) }],
        });
        expect(tagOf(lead)).toBe('Upcoming');
      });

      it('an older server with no roleSteps falls back to the roles: Lead / TPB "Open early", Admin (label only) "Open early", PPU / Assessor "Upcoming"', () => {
        expect(tagOf(early({ roles: ['LEAD_ASSESSOR'], step: at(3) }))).toBe('Open early');
        expect(tagOf(early({ roles: ['TPB'], step: at(4) }))).toBe('Open early');
        expect(tagOf(early({ roles: ['PPU'], step: at(5) }))).toBe('Upcoming');
        expect(tagOf(early({ roles: ['ADMIN'], step: at(3) }))).toBe('Open early');
        expect(tagOf(early({ roles: ['ASSESSOR'], step: at(1) }))).toBe('Upcoming');
      });
    });

    it('picker: an early-open timeline with the step upcoming reads "Open early", with when the step opens', () => {
      const [option] = timelineOptions([early()]);
      expect(option.tag).toBe('Open early');
      expect(option.description).toBe('Open early · step opens 20 Dec 2026, 09:00 CET (Rome)');
      // earlyOpen once the step is open is just "Open".
      expect(timelineOptions([early({ step: { ...upcoming, state: 'in_progress', closesAt: '2026-12-30T18:00' } })])[0].tag).toBe('Open');
      // Without a readable moment: the words alone.
      expect(timelineOptions([early({ step: { ...upcoming, opensAt: '' } })])[0].description).toBe('Open early');
    });

    it('row: on a writable page, an unmoved row (step_upcoming) is marked read only; a moved row (null) is not', () => {
      expect(toRowVm(row({ readOnlyReason: 'step_upcoming' }), true).lockedNote).toBe('Read only until your step opens');
      expect(toRowVm(row({ readOnlyReason: null }), true).lockedNote).toBeNull();
      // A read-only page already says it in its banner: no mark on every row.
      expect(toRowVm(row({ readOnlyReason: 'step_upcoming' }), false).lockedNote).toBeNull();
      expect(toRowVm(row({ readOnlyReason: 'step_upcoming' })).lockedNote).toBeNull();
    });
  });
});

describe('roundTwoWaitingText (RSG-R-5)', () => {
  const LINE = 'The QA Admin has not brought results into Round 2 yet. They show here once they do.';
  const leadStep = { role: 'LEAD_ASSESSOR', position: 3, name: 'Lead assessment', opensAt: '2026-12-10T09:00', closesAt: '2026-12-30T18:00', state: 'in_progress' as const };
  const lead = (patch: Partial<WorklistTimeline> = {}) => timeline({ roles: ['LEAD_ASSESSOR'], step: leadStep, roleSteps: [leadStep], roundTwoHasResults: false, ...patch });

  it('Lead step in progress and the field false: the sentence', () => {
    expect(roundTwoWaitingText(lead())).toBe(LINE);
  });

  it('an Admin with a Lead assignment (a LEAD_ASSESSOR roleStep) reads it too', () => {
    expect(roundTwoWaitingText(lead({ roles: ['ADMIN', 'LEAD_ASSESSOR'] }))).toBe(LINE);
  });

  it('Assessor-only, TPB or PPU callers never see it', () => {
    for (const role of ['ASSESSOR', 'TPB', 'PPU']) {
      const own = { ...leadStep, role };
      expect(roundTwoWaitingText(lead({ roles: [role], step: own, roleSteps: [own] }))).toBeNull();
    }
  });

  it('an Admin with empty roleSteps, or without roleSteps, gets null', () => {
    expect(roundTwoWaitingText(lead({ roles: ['ADMIN'], roleSteps: [] }))).toBeNull();
    expect(roundTwoWaitingText(lead({ roles: ['ADMIN'], roleSteps: undefined }))).toBeNull();
  });

  it('the Lead step not in progress: null', () => {
    const upcoming = { ...leadStep, state: 'upcoming' as const };
    expect(roundTwoWaitingText(lead({ roleSteps: [upcoming] }))).toBeNull();
  });

  it('field true or absent, or no timeline: null (RSG-N-3)', () => {
    expect(roundTwoWaitingText(lead({ roundTwoHasResults: true }))).toBeNull();
    expect(roundTwoWaitingText(lead({ roundTwoHasResults: undefined }))).toBeNull();
    expect(roundTwoWaitingText(null)).toBeNull();
  });
});

describe('leadUnsentText (changes/lead-unsent-escalation-warning)', () => {
  const step = (status: 'in_progress' | 'closed') => ({ position: 3, audience: 'lead_assessors' as const, name: 'QA open for Lead Assessors', opensAt: '2026-12-21T16:35', closesAt: '2026-12-21T17:40', status });
  const withLead = (status: 'in_progress' | 'closed', roles: readonly string[]) => timeline({ roles, steps: [step(status)] });

  it('Lead step open: a Lead is told to click Finish before the step closes, with the closing moment', () => {
    const text = leadUnsentText(withLead('in_progress', ['LEAD_ASSESSOR']), 1, false);
    expect(text).toContain('1 result has escalated comments that have not reached the Third-Party Broker yet');
    expect(text).toContain('click Finish before the Lead step closes (21 Dec 2026, 17:40');
  });

  it('counts in the plural', () => {
    expect(leadUnsentText(withLead('in_progress', ['LEAD_ASSESSOR']), 3, false)).toContain('3 results have escalated comments');
  });

  it('Lead step closed: an Admin is told to act as Lead Assessor and click Finish; a Lead to ask a QA Admin', () => {
    expect(leadUnsentText(withLead('closed', ['ADMIN']), 2, true)).toContain('act as Lead Assessor and click Finish to send them');
    expect(leadUnsentText(withLead('closed', ['LEAD_ASSESSOR']), 1, false)).toContain('Ask a QA Admin to send it');
  });

  it('nobody else is told: an Assessor, a TPB or a PPU gets null', () => {
    for (const role of ['ASSESSOR', 'TPB', 'PPU']) expect(leadUnsentText(withLead('closed', [role]), 2, false)).toBeNull();
  });

  it('0, absent (older server) or no timeline: null', () => {
    expect(leadUnsentText(withLead('in_progress', ['LEAD_ASSESSOR']), 0, false)).toBeNull();
    expect(leadUnsentText(withLead('in_progress', ['LEAD_ASSESSOR']), undefined, true)).toBeNull();
    expect(leadUnsentText(null, 2, true)).toBeNull();
  });

  it('the row carries the flag; absent (older server) reads false', () => {
    expect(toRowVm(row({ leadUnsent: true })).unsent).toBe(true);
    expect(toRowVm(row()).unsent).toBe(false);
  });
});

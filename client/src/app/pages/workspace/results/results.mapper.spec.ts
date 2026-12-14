import { QA_STATUSES, WorklistRow, WorklistTimeline } from '../../../core/api/assessment.models';
import { STATUS_CLASSES, STATUS_LABELS, earlyOpenText, readOnlyReasonOf, readOnlyText, timelineOptions, toRowVm } from './results.mapper';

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

  it('the code is text for the table and the link, the row id is the membership (one result can be listed twice)', () => {
    const vm = toRowVm(row({ membershipId: 41 }));
    expect(vm.code).toBe('9890');
    expect(vm.id).toBe(41);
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
      'You are viewing this timeline as an admin: results open as Assessor (Lead Assessor in round 2). Switch to Read only in Act as.',
    );
    expect(readOnlyText('step_upcoming')).toBe('Your assessment step has not opened yet: results open read only until it does.');
    expect(readOnlyText('step_closed')).toBe('Your assessment step has closed: results open read only.');
    expect(readOnlyText('no_step')).toBe('This timeline has no step for your role: results open read only.');
  });

  describe('move-ahead-early (front contract § 4): results moved to the Lead / TPB step before it opens', () => {
    const upcoming = { ...timeline().step!, position: 3, name: 'Lead assessment', state: 'upcoming' as const, opensAt: '2026-12-20T09:00' };
    const early = (patch: Partial<WorklistTimeline> = {}) => timeline({ roles: ['LEAD_ASSESSOR'], step: upcoming, earlyOpen: true, ...patch });

    it('a writable page on an early-open timeline has no read-only banner, it explains the early open instead', () => {
      expect(readOnlyReasonOf(early(), true)).toBeNull();
      expect(readOnlyText(readOnlyReasonOf(early(), true))).toBeNull();
      expect(earlyOpenText(early(), true)).toBe(
        'Some results were moved to your step early: you can assess those now; the rest open when your step does.',
      );
    });

    it('no early note without earlyOpen, without an upcoming step, or when the server says the page is not writable', () => {
      expect(earlyOpenText(timeline({ step: upcoming }), true)).toBeNull();
      expect(earlyOpenText(early({ step: { ...upcoming, state: 'in_progress' } }), true)).toBeNull();
      expect(earlyOpenText(early({ step: null }), true)).toBeNull();
      expect(earlyOpenText(null, true)).toBeNull();
      // Not writable (a role the server does not open early): the step-upcoming banner stays, no early note.
      expect(earlyOpenText(early(), false)).toBeNull();
      expect(readOnlyReasonOf(early(), false)).toBe('step_upcoming');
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

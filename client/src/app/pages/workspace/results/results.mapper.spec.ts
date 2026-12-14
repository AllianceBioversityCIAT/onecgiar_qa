import { QA_STATUSES, WorklistRow, WorklistTimeline } from '../../../core/api/assessment.models';
import { STATUS_CLASSES, STATUS_LABELS, readOnlyReasonOf, readOnlyText, timelineOptions, toRowVm } from './results.mapper';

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
});

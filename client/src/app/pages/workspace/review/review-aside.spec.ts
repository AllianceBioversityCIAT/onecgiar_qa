import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { QaSelect } from '../../../ui';
import { ReviewAside } from './review-aside';
import { ResultHeaderVm, SectionNavVm } from './review-model';

const RESULT = {
  code: 'R-1',
  title: 'Result',
  type: 'Innovation',
  programCode: 'SP09',
  programName: 'SP09 Climate Action',
  timeline: 'Annual report 2026',
  step: 'Step 1 · Assessment',
  status: 'Pending',
  statusClass: '',
  isAuto: false,
  assessor: 'A',
  showAssessedBy: false,
  instructions: '',
  locked: false,
  lockedNote: '',
  reportingUrl: null,
  details: [],
} satisfies ResultHeaderVm;

const SECTIONS: SectionNavVm[] = [
  { n: 1, name: 'General information', active: false, open: 0 },
  { n: 2, name: 'Evidence', active: true, open: 2 },
  { n: 3, name: 'Partners', active: false, open: 1 },
];

describe('ReviewAside — narrow layout uses the shared select for the sections', () => {
  const mount = () => {
    const fixture = TestBed.createComponent(ReviewAside);
    fixture.componentRef.setInput('result', RESULT);
    fixture.componentRef.setInput('sections', SECTIONS);
    fixture.componentRef.setInput('narrow', true);
    fixture.detectChanges();
    return fixture;
  };

  it('shows qa-select (no native select) on the active section, with pending counts as descriptions', () => {
    const fixture = mount();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('select')).toBeNull();
    const select = fixture.debugElement.query(By.directive(QaSelect)).componentInstance as QaSelect;
    expect(select.value()).toBe('1');
    expect(select.label()).toBe('Sections');
    expect(select.options().map((o) => `${o.label} | ${o.description}`)).toEqual(['1. General information | Complete', '2. Evidence | 2 fields need review', '3. Partners | 1 field needs review']);
  });

  it('choosing a section emits its index, as the native select did', () => {
    const fixture = mount();
    const went: number[] = [];
    fixture.componentInstance.go.subscribe((i) => went.push(i));
    const select = fixture.debugElement.query(By.directive(QaSelect)).componentInstance as QaSelect;
    select.value.set('2');
    expect(went).toEqual([2]);
  });
});

describe('ReviewAside: what the progress and the lock note say', () => {
  const mount = (result: ResultHeaderVm, approved = 1, total = 19, extra = 0, extraLabel = 'with comments') => {
    const fixture = TestBed.createComponent(ReviewAside);
    fixture.componentRef.setInput('result', result);
    fixture.componentRef.setInput('sections', SECTIONS);
    fixture.componentRef.setInput('approved', approved);
    fixture.componentRef.setInput('extra', extra);
    fixture.componentRef.setInput('extraLabel', extraLabel);
    fixture.componentRef.setInput('total', total);
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ');
  };

  it('counts approved fields with the one verb of the page, never "resolved"', () => {
    const text = mount(RESULT);
    expect(text).toContain('1 of 19 fields approved');
    expect(text).not.toContain('resolved');
  });

  it('1 approved + 1 commented reads "1 of 19 fields approved · 1 with comments", never 2 approved', () => {
    const text = mount(RESULT, 1, 19, 1);
    expect(text).toContain('1 of 19 fields approved · 1 with comments');
    expect(text).not.toContain('2 of 19');
  });

  it('Lead round 2 names the others "escalated"; none = nothing added', () => {
    expect(mount(RESULT, 3, 19, 2, 'escalated')).toContain('3 of 19 fields approved · 2 escalated');
    expect(mount(RESULT, 3, 19, 0, 'escalated')).not.toContain('·');
  });

  it('shows the note of the lock the mapper sends', () => {
    expect(mount({ ...RESULT, locked: true, lockedNote: 'Your comments and decisions go to the Third-Party Broker, not to the program.' })).toContain(
      'Your comments and decisions go to the Third-Party Broker, not to the program.',
    );
  });
});

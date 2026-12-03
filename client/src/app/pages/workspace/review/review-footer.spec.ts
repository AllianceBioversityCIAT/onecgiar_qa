import { TestBed } from '@angular/core/testing';
import { ReviewFooter } from './review-footer';

describe('ReviewFooter confirm text (UAT D1)', () => {
  const confirmText = (inputs: Record<string, unknown>): string => {
    const fixture = TestBed.createComponent(ReviewFooter);
    fixture.componentRef.setInput('mode', 'confirm');
    fixture.componentRef.setInput('resolvedCount', 9);
    fixture.componentRef.setInput('commentedCount', 0);
    fixture.componentRef.setInput('finishTo', 'Pending for TPB review');
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
    return (fixture.nativeElement.querySelector('#review-finish-text') as HTMLElement).textContent!.replace(/\s+/g, ' ').trim();
  };

  it('Lead round 2 with one escalated field: "9 fields reviewed, 1 escalated to the TPB."', () => {
    const t = confirmText({ escalated: 1 });
    expect(t).toContain('9 fields reviewed, 1 escalated to the TPB.');
    expect(t).not.toContain('with comments');
  });

  it('Lead round 2 with none escalated: only "9 fields reviewed."', () => {
    const t = confirmText({ escalated: 0 });
    expect(t).toContain('9 fields reviewed.');
    expect(t).not.toContain('escalated');
    expect(t).not.toContain('with comments');
  });

  it('every other reader keeps "N with comments"', () => {
    expect(confirmText({ commentedCount: 3 })).toContain('9 fields reviewed, 3 with comments.');
  });
});

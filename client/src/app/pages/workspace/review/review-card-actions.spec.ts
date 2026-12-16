import { TestBed } from '@angular/core/testing';
import { ReviewCardActions } from './review-card-actions';
import { FieldActions } from './review-model';

describe('ReviewCardActions Undo says what it undoes (UX sweep 15-Dec)', () => {
  const none: FieldActions = {
    approve: false, highlight: null, decide: false, editNote: false, markDone: false, undo: null,
    secondary: true, secondaryLabel: 'Commented', count: 1,
  } as unknown as FieldActions;
  const render = (undo: FieldActions['undo']) => {
    const fixture = TestBed.createComponent(ReviewCardActions);
    fixture.componentRef.setInput('actions', { ...none, undo });
    fixture.componentRef.setInput('label', 'Title of Result');
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };
  const undoButton = (el: HTMLElement) => [...el.querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith('Undo'))!;

  it('approved and commented: the visible text is "Undo approval", the name keeps the field', () => {
    const b = undoButton(render('approval'));
    expect(b.textContent!.trim()).toBe('Undo approval');
    expect(b.getAttribute('aria-label')).toBe('Undo approval of Title of Result');
  });

  it('the TPB decision and the PPU done name theirs', () => {
    expect(undoButton(render('decision')).textContent!.trim()).toBe('Undo decision');
    expect(undoButton(render('done')).textContent!.trim()).toBe('Undo done');
  });
});

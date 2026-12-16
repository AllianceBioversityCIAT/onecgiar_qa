import { TestBed } from '@angular/core/testing';
import { StepDeadline } from './step-deadline';
import { StepDeadlineConfirm } from './step-deadline-confirm';

// F-060 + reopen step 1: the closing confirmation says what can still be undone. Only step 1 can be reopened, by an
// Admin, until a science program responds in step 2, step 2 closes or round 2 starts (REOPEN_STEP_TWO_STARTED / REOPEN_ROUND_TWO_STARTED); other steps can't.
function deadline(step: number, level: StepDeadline['level'] = 'soon'): StepDeadline {
  return {
    step,
    rome: 'Fri 11 Dec 2026, 23:30 CET',
    local: 'Fri 11 Dec 2026, 17:30',
    zone: 'Bogota, GMT-5',
    sameAsRome: false,
    dayWord: 'today',
    left: 'in 1 hour 31 minutes',
    level,
    changed: true,
    confirm: true,
  };
}

async function consequence(deadlines: readonly StepDeadline[]): Promise<string> {
  const fixture = TestBed.createComponent(StepDeadlineConfirm);
  fixture.componentRef.setInput('deadlines', deadlines);
  fixture.componentRef.setInput('open', true);
  await fixture.whenStable();
  const text = (document.body.textContent ?? '').replace(/\s+/g, ' ');
  fixture.destroy();
  return text;
}

const STEP_ONE = 'An Admin can reopen step 1 until a science program responds in step 2, step 2 closes or round 2 starts.';

describe('StepDeadlineConfirm · what closing undoes', () => {
  it('step 1 closing: says an Admin can reopen it until a science program responds in step 2, step 2 closes or round 2 starts', async () => {
    const text = await consequence([deadline(1)]);
    expect(text).toContain(STEP_ONE);
    expect(text).not.toContain("The platform can't reopen it afterwards.");
  });

  it('step 1 closing time already passed: same sentence', async () => {
    const text = await consequence([deadline(1, 'past')]);
    expect(text).toContain(`A closing time that has passed closes the step: its finished results go to Reporting and its dates can no longer be moved. ${STEP_ONE}`);
  });

  it('another step: stays as before, it cannot be reopened', async () => {
    const text = await consequence([deadline(2)]);
    expect(text).toContain("When it closes, its finished results go to Reporting and its dates can no longer be moved. The platform can't reopen it afterwards.");
    expect(text).not.toContain('reopen step 1');
  });

  it('several steps with step 1: only step 1 can be reopened', async () => {
    const text = await consequence([deadline(1), deadline(3)]);
    expect(text).toContain(`When a step closes, its finished results go to Reporting and its dates can no longer be moved. Only step 1 can be reopened: ${STEP_ONE.replace('An Admin can reopen step 1', 'an Admin can reopen it')}`);
  });

  it('several steps without step 1: stays as before', async () => {
    const text = await consequence([deadline(2), deadline(3)]);
    expect(text).toContain("When a step closes, its finished results go to Reporting and its dates can no longer be moved. The platform can't reopen it afterwards.");
  });
});

import { TestBed } from '@angular/core/testing';
import { QaCyclePanel, cyclePanelView } from './cycle-panel';

describe('cyclePanelView', () => {
  it('draws one segment per step and puts the closing time on its own line', () => {
    expect(cyclePanelView('Step 2 of 5 · closes 20 Nov, 23:59 CET')).toEqual({
      step: 'Step 2 of 5',
      detail: 'Closes 20 Nov, 23:59 CET',
      segments: ['done', 'current', 'upcoming', 'upcoming', 'upcoming'],
    });
  });

  it('marks every step done when the batch has finished', () => {
    expect(cyclePanelView('All 4 steps completed').segments).toEqual(['done', 'done', 'done', 'done']);
  });

  it('shows other lines as they are, with no bar', () => {
    expect(cyclePanelView('Waiting for results')).toEqual({ step: 'Waiting for results', detail: '', segments: [] });
    expect(cyclePanelView('No main batch yet').segments).toEqual([]);
  });
});

describe('QaCyclePanel', () => {
  const render = (batch: string | null) => {
    const fixture = TestBed.createComponent(QaCyclePanel);
    fixture.componentRef.setInput('card', { name: '2026 cycle', status: 'Active', line: 'Step 1 of 5 · opens in 41 days', batch });
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('names the main batch it talks about, since the page beside it may be on another timeline (UX sweep 15-Dec)', () => {
    const el = render('Main Batch - 2026');
    expect(el.querySelector('[data-testid="cycle-panel-batch"]')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Main batch: Main Batch - 2026');
    expect(el.textContent).toContain('Step 1 of 5');
  });

  it('a long batch name wraps instead of ending in "…" (2x text, review 15-Dec)', () => {
    const line = render('Main Batch - 2026 annual reporting').querySelector('[data-testid="cycle-panel-batch"]')!;
    expect(line.classList.contains('truncate')).toBe(false);
    expect(line.classList.contains('break-words')).toBe(true);
  });

  it('without a main batch name it still says "Main batch"', () => {
    expect(render(null).querySelector('[data-testid="cycle-panel-batch"]')?.textContent?.trim()).toBe('Main batch');
  });
});

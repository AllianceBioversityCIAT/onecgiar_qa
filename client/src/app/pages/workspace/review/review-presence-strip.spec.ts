// @akili-spec changes/review-live-presence
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { ReviewPresence } from './review-presence';
import { ReviewPresenceStrip } from './review-presence-strip';
import { ReviewStore } from './review-store';

const NOW = new Date('2026-12-12T10:01:30.000Z');
const nick = (id: number, nickname: string | null, admin = false) => ({ id, nickname, admin });

describe('ReviewPresenceStrip (review-live-presence T-6)', () => {
  const present = signal<readonly ReturnType<typeof nick>[]>([]);
  const changes = signal<readonly { author: ReturnType<typeof nick>; at: string }[]>([]);
  const view = signal<{ round?: 1 | 2 } | null>({ round: 1 });
  const refreshing = signal(false);
  const refresh = vi.fn(() => Promise.resolve());

  const mount = () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: ReviewPresence, useValue: { present, changes } },
        { provide: ReviewStore, useValue: { view, refreshing, refresh } },
      ],
    });
    const fixture = TestBed.createComponent(ReviewPresenceStrip);
    fixture.detectChanges();
    return fixture;
  };
  const text = (el: HTMLElement) => el.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    present.set([]);
    changes.set([]);
    view.set({ round: 1 });
    refreshing.set(false);
    refresh.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it('is absent when nobody else is here and nothing changed', () => {
    const el: HTMLElement = mount().nativeElement;
    expect(el.querySelector('[role="status"]')).toBeNull();
    expect(text(el)).toBe('');
  });

  it('lists the others in one line, an Admin as Admin · name, a missing nickname as Assessor', () => {
    present.set([nick(2, 'Bea'), nick(3, null), nick(4, 'Ann', true)]);
    const el: HTMLElement = mount().nativeElement;
    const line = el.querySelector('[data-testid="review-presence-here"]')!.textContent!.trim();
    expect(line).toBe('Also here: Bea, Assessor #3, Admin · Ann');
    expect(el.querySelector('[data-testid="review-presence-changed"]')).toBeNull();
  });

  it('names the changers most recent first with the time of the most recent, and offers Refresh', () => {
    changes.set([
      { author: nick(2, 'A'), at: '2026-12-12T10:00:30.000Z' },
      { author: nick(3, 'C'), at: '2026-12-12T09:59:00.000Z' },
    ]);
    const el: HTMLElement = mount().nativeElement;
    const notice = el.querySelector('[data-testid="review-presence-changed"]')!;
    expect(notice.querySelector('p')!.textContent!.trim()).toBe('A, C changed this result 1 min ago.');
    expect(notice.querySelector('button')!.textContent!.trim()).toBe('Refresh');
  });

  it('says just now under a minute', () => {
    changes.set([{ author: nick(2, 'A'), at: '2026-12-12T10:01:10.000Z' }]);
    expect(text(mount().nativeElement)).toContain('A changed this result just now.');
  });

  it('shows no notice in round 2, even when changes arrive', () => {
    view.set({ round: 2 });
    changes.set([{ author: nick(2, 'A'), at: '2026-12-12T10:00:30.000Z' }]);
    const el: HTMLElement = mount().nativeElement;
    expect(el.querySelector('[data-testid="review-presence-changed"]')).toBeNull();
    expect(text(el)).not.toContain('changed this result');
  });

  it('Refresh reads the result again and shows loading while it runs', () => {
    changes.set([{ author: nick(2, 'A'), at: '2026-12-12T10:00:30.000Z' }]);
    const fixture = mount();
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');
    expect(button.getAttribute('aria-busy')).toBeNull();
    button.click();
    expect(refresh).toHaveBeenCalledTimes(1);
    refreshing.set(true);
    fixture.detectChanges();
    expect(button.getAttribute('aria-busy')).toBe('true');
  });

  it('is one polite live region', () => {
    present.set([nick(2, 'Bea')]);
    const el: HTMLElement = mount().nativeElement;
    const region = el.querySelector('[role="status"]')!;
    expect(region.getAttribute('aria-live')).toBe('polite');
  });

  it('keeps the ticking time out of the live region: announced text is stable while the visible time moves', () => {
    changes.set([{ author: nick(2, 'A'), at: '2026-12-12T10:00:30.000Z' }]);
    const fixture = mount();
    const el: HTMLElement = fixture.nativeElement;
    const announced = () => {
      const copy = el.querySelector('[aria-live]')!.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
      return text(copy);
    };
    const visible = () => text(el.querySelector('[data-testid="review-presence-changed"] p') as HTMLElement);
    expect(visible()).toBe('A changed this result 1 min ago.');
    const before = announced();
    expect(before).toBe('A changed this result.Refresh');
    expect(before).not.toContain('min ago');
    vi.advanceTimersByTime(60_000);
    fixture.detectChanges();
    expect(visible()).toBe('A changed this result 2 min ago.');
    expect(announced()).toBe(before);
  });
});

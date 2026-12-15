import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QuickComment } from '../../../core/api/assessment.models';
import { QuickCommentOutcome, ReviewStore } from './review-store';
import { ReviewQuickComments } from './review-quick-comments';

// F-006: the picker of the role's saved texts. Edit and Delete only on what the caller saved, an inline question
// before a delete, busy buttons that survive a double tap, and every refusal shown under its row.

const FIXED: QuickComment = { id: -3, body: 'Please spell out acronyms', createdAt: '2021-10-27T00:00:00.000Z', editable: false };
const THEIRS: QuickComment = { id: 4, body: 'Name the partner.', createdAt: '2026-11-11T10:00:00.000Z', editable: false };
const MINE: QuickComment = { id: 3, body: 'Add the evidence link.', createdAt: '2026-11-10T10:00:00.000Z', editable: true };

/** What the picker uses of the store: the list, the lock and the two writes. */
class FakeStore {
  quickComments = signal<readonly QuickComment[]>([MINE, THEIRS, FIXED]);
  quickBusy = signal<{ readonly id: number; readonly kind: 'edit' | 'delete' } | null>(null);
  editQuickComment = vi.fn<(id: number, body: string) => Promise<QuickCommentOutcome>>(async () => ({ ok: true }));
  deleteQuickComment = vi.fn<(id: number) => Promise<QuickCommentOutcome>>(async () => ({ ok: true }));
}

@Component({
  imports: [ReviewQuickComments],
  template: `<qa-review-quick-comments (pick)="picked.push($event)" />`,
})
class Host {
  readonly picked: string[] = [];
}

describe('ReviewQuickComments (F-006)', () => {
  let store: FakeStore;
  let host: Host;

  const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const label = (el: Element) => el.getAttribute('aria-label') ?? text(el);
  const buttons = () => [...document.querySelectorAll('button')];
  const byName = (name: string) => buttons().find((b) => label(b) === name);
  const byPrefix = (prefix: string) => buttons().filter((b) => label(b).startsWith(prefix));
  const settle = async (fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) => {
    for (let i = 0; i < 3; i++) {
      await Promise.resolve();
      fixture.detectChanges();
    }
    await fixture.whenStable();
    fixture.detectChanges();
  };

  const open = async () => {
    const fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    fixture.detectChanges();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button')!.click();
    await settle(fixture);
    return fixture;
  };

  beforeEach(() => {
    store = new FakeStore();
    TestBed.configureTestingModule({ providers: [{ provide: ReviewStore, useValue: store }] });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    document.querySelectorAll('.cdk-overlay-container').forEach((el) => el.replaceChildren());
  });

  it('lists every text; Edit and Delete appear only on the one the caller saved', async () => {
    await open();
    expect(byName('Add the evidence link.')).toBeDefined();
    expect(byName('Name the partner.')).toBeDefined();
    expect(byName('Please spell out acronyms')).toBeDefined();
    expect(byPrefix('Edit quick comment:').map(label)).toEqual(['Edit quick comment: Add the evidence link.']);
    expect(byPrefix('Delete quick comment:').map(label)).toEqual(['Delete quick comment: Add the evidence link.']);
  });

  it('a long text names its buttons by its first 60 characters, not by all 2,000', async () => {
    store.quickComments.set([{ ...MINE, body: 'x'.repeat(300) }]);
    await open();
    const edit = byPrefix('Edit quick comment:')[0];
    expect(label(edit).length).toBeLessThan(90);
    expect(label(edit).endsWith('…')).toBe(true);
  });

  it('picking a text emits it and still works as before', async () => {
    await open();
    byName('Name the partner.')!.click();
    expect(host.picked).toEqual(['Name the partner.']);
  });

  describe('edit', () => {
    const startEdit = async (fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) => {
      byPrefix('Edit quick comment:')[0].click();
      await settle(fixture);
      return document.querySelector<HTMLTextAreaElement>('#quick-edit-3')!;
    };
    const type = (box: HTMLTextAreaElement, value: string, fixture: { detectChanges(): void }) => {
      box.value = value;
      box.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };

    it('opens the text in a box with Save and Cancel; Save waits for a changed, non-empty text', async () => {
      const fixture = await open();
      const box = await startEdit(fixture);
      expect(box.value).toBe('Add the evidence link.');
      expect((byName('Save') as HTMLButtonElement).disabled).toBe(true); // unchanged
      type(box, '   ', fixture);
      expect((byName('Save') as HTMLButtonElement).disabled).toBe(true); // empty
      type(box, 'Add the evidence link (DOI or URL).', fixture);
      expect((byName('Save') as HTMLButtonElement).disabled).toBe(false);
      expect(byName('Cancel')).toBeDefined();
    });

    it('Save sends the id and the text; on success the row is back to a plain row', async () => {
      const fixture = await open();
      const box = await startEdit(fixture);
      type(box, 'Add the evidence link (DOI or URL).', fixture);
      byName('Save')!.click();
      await settle(fixture);
      expect(store.editQuickComment).toHaveBeenCalledWith(3, 'Add the evidence link (DOI or URL).');
      expect(document.querySelector('#quick-edit-3')).toBeNull();
      expect(byPrefix('Edit quick comment:')).toHaveLength(1);
    });

    it('Cancel leaves the text as it was and sends nothing', async () => {
      const fixture = await open();
      const box = await startEdit(fixture);
      type(box, 'Something else', fixture);
      byName('Cancel')!.click();
      await settle(fixture);
      expect(store.editQuickComment).not.toHaveBeenCalled();
      expect(document.querySelector('#quick-edit-3')).toBeNull();
      expect(byName('Add the evidence link.')).toBeDefined();
    });

    it('Esc inside the box cancels the edit and does not close the menu', async () => {
      const fixture = await open();
      const box = await startEdit(fixture);
      box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await settle(fixture);
      expect(document.querySelector('#quick-edit-3')).toBeNull();
      expect(document.querySelector('[aria-label="Quick comments"]')).not.toBeNull();
    });

    it('typing in the box never reaches the menu (its typeahead would jump to another row)', async () => {
      const fixture = await open();
      const box = await startEdit(fixture);
      const seen = vi.fn();
      document.querySelector('[aria-label="Quick comments"]')!.addEventListener('keydown', seen);
      box.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
      box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      expect(seen).not.toHaveBeenCalled();
    });

    it('a text over 2,000 characters says so and cannot be saved', async () => {
      const fixture = await open();
      const box = await startEdit(fixture);
      type(box, 'x'.repeat(2001), fixture);
      expect((byName('Save') as HTMLButtonElement).disabled).toBe(true);
      expect(text(document.querySelector('[role="alert"]')!)).toContain('within 2,000 characters');
    });

    it('a refusal stays under the row, with the box open and the text kept (a toast would sit behind the panel)', async () => {
      store.editQuickComment.mockResolvedValueOnce({ ok: false, message: 'This text is already in the list.' });
      const fixture = await open();
      const box = await startEdit(fixture);
      type(box, 'Name the partner.', fixture);
      byName('Save')!.click();
      await settle(fixture);
      expect(text(document.querySelector('[data-testid="quick-comment-error"]')!)).toBe('This text is already in the list.');
      expect(document.querySelector<HTMLTextAreaElement>('#quick-edit-3')!.value).toBe('Name the partner.');
      expect(box.getAttribute('aria-invalid')).toBe('true');
    });

    it('while the write is on its way Save spins and is disabled, every other control waits, and a second tap sends nothing', async () => {
      let finish!: (o: QuickCommentOutcome) => void;
      store.editQuickComment.mockImplementationOnce(() => {
        store.quickBusy.set({ id: 3, kind: 'edit' });
        return new Promise<QuickCommentOutcome>((resolve) => (finish = resolve));
      });
      const fixture = await open();
      const box = await startEdit(fixture);
      type(box, 'New text', fixture);
      const save = byName('Save') as HTMLButtonElement;
      save.click();
      await settle(fixture);
      expect(save.disabled).toBe(true);
      expect(save.getAttribute('aria-busy')).toBe('true');
      (byName('Cancel') as HTMLButtonElement).click(); // Cancel is locked too
      expect(document.querySelector('#quick-edit-3')).not.toBeNull();
      save.click();
      await settle(fixture);
      expect(store.editQuickComment).toHaveBeenCalledTimes(1);
      store.quickBusy.set(null);
      finish({ ok: true });
      await settle(fixture);
      expect(document.querySelector('#quick-edit-3')).toBeNull();
    });
  });

  describe('delete', () => {
    it('asks first, naming the text; nothing is sent until the confirmation', async () => {
      const fixture = await open();
      byPrefix('Delete quick comment:')[0].click();
      await settle(fixture);
      const ask = document.querySelector('[role="alertdialog"]')!;
      expect(text(ask)).toContain('Delete this quick comment?');
      expect(text(ask)).toContain('Add the evidence link.');
      expect(store.deleteQuickComment).not.toHaveBeenCalled();
    });

    it('Cancel closes the question and keeps the text', async () => {
      const fixture = await open();
      byPrefix('Delete quick comment:')[0].click();
      await settle(fixture);
      byName('Cancel')!.click();
      await settle(fixture);
      expect(document.querySelector('[role="alertdialog"]')).toBeNull();
      expect(store.deleteQuickComment).not.toHaveBeenCalled();
    });

    it('"Delete quick comment" sends the id', async () => {
      const fixture = await open();
      byPrefix('Delete quick comment:')[0].click();
      await settle(fixture);
      byName('Delete quick comment')!.click();
      await settle(fixture);
      expect(store.deleteQuickComment).toHaveBeenCalledWith(3);
      expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    });

    it('a refusal stays in the question, under the text, and the question stays open', async () => {
      store.deleteQuickComment.mockResolvedValueOnce({ ok: false, message: 'Try again in a moment.' });
      const fixture = await open();
      byPrefix('Delete quick comment:')[0].click();
      await settle(fixture);
      byName('Delete quick comment')!.click();
      await settle(fixture);
      expect(text(document.querySelector('[data-testid="quick-comment-error"]')!)).toBe('Try again in a moment.');
      expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
    });

    it('while the delete is on its way the button spins and is disabled: a second tap deletes nothing', async () => {
      let finish!: (o: QuickCommentOutcome) => void;
      store.deleteQuickComment.mockImplementationOnce(() => {
        store.quickBusy.set({ id: 3, kind: 'delete' });
        return new Promise<QuickCommentOutcome>((resolve) => (finish = resolve));
      });
      const fixture = await open();
      byPrefix('Delete quick comment:')[0].click();
      await settle(fixture);
      const confirm = byName('Delete quick comment') as HTMLButtonElement;
      confirm.click();
      await settle(fixture);
      expect(confirm.disabled).toBe(true);
      expect(confirm.getAttribute('aria-busy')).toBe('true');
      confirm.click();
      await settle(fixture);
      expect(store.deleteQuickComment).toHaveBeenCalledTimes(1);
      store.quickBusy.set(null);
      finish({ ok: true });
      await settle(fixture);
    });
  });

  it('the controls of the other rows wait while a write is on its way', async () => {
    store.quickComments.set([MINE, { ...MINE, id: 5, body: 'Another of mine.' }]);
    store.quickBusy.set({ id: 3, kind: 'delete' });
    await open();
    expect(byPrefix('Edit quick comment:').every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    expect(byPrefix('Delete quick comment:').every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
  });

  it('says so when the search matches nothing', async () => {
    const fixture = await open();
    const search = document.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'zzzz';
    search.dispatchEvent(new Event('input'));
    await settle(fixture);
    expect(text(document.querySelector('[aria-label="Quick comments"]')!)).toContain('Nothing matches that search.');
  });
});

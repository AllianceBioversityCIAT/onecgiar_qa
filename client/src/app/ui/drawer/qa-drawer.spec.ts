import { Dialog } from '@angular/cdk/dialog';
import { Location } from '@angular/common';
import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, RouterOutlet, provideRouter } from '@angular/router';
import { BrnSheet } from '@spartan-ng/brain/sheet';
import { AuthSession } from '../../core/auth/auth-session';
import { unsavedChangesGuard } from '../../core/forms/unsaved-changes';
import { discardGuard } from './discard-guard';
import { QaDrawerImports } from './qa-drawer';

/** A workspace view with an editing drawer, wired like the real ones (Add comment, Invite assessor). */
@Component({
  selector: 'qa-drawer-page',
  imports: [QaDrawerImports],
  template: `
    <button id="open-drawer" type="button" (click)="open.set(true)">Add comment</button>
    <qa-drawer [(open)]="open" title="Add comment" [closeGuard]="discard.guard">
      <textarea id="drawer-text" aria-label="Comment" [value]="text()" (input)="onInput($event)"></textarea>
    </qa-drawer>
  `,
})
class DrawerPage {
  readonly open = signal(false);
  readonly text = signal('');
  readonly discard = discardGuard(this.open, () => !!this.text().trim());

  protected onInput(event: Event): void {
    this.text.set((event.target as HTMLTextAreaElement).value);
  }
}

@Component({ selector: 'qa-drawer-other', template: '<p id="other-view">Other</p>' })
class OtherPage {}

@Component({ imports: [RouterOutlet], template: '<router-outlet />' })
class Root {}

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector);

describe('QaDrawer and navigation (UX-01)', () => {
  let fixture: ComponentFixture<Root>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'other', component: OtherPage },
          { path: 'review/:id', component: DrawerPage, canDeactivate: [unsavedChangesGuard] },
        ]),
        { provide: AuthSession, useValue: { isSignedIn: () => true } },
      ],
    });
    // Listen to the browser's popstate, as the app does after its first navigation.
    TestBed.inject(Router).setUpLocationChangeListener();
    fixture = TestBed.createComponent(Root);
    fixture.autoDetectChanges();
  });

  afterEach(() => vi.restoreAllMocks());

  async function settle() {
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 30));
    await fixture.whenStable();
  }

  async function go(url: string) {
    await TestBed.inject(Router).navigateByUrl(url);
    await settle();
  }

  /** The header arrow (QaShell.back) and the browser Back button: a history pop (popstate). */
  async function browserBack() {
    TestBed.inject(Location).back();
    await settle();
  }

  const page = () => fixture.debugElement.query(By.directive(DrawerPage)).componentInstance as DrawerPage;

  async function openAndType(value: string) {
    $('#open-drawer')!.click();
    await settle();
    const box = $<HTMLTextAreaElement>('[role="dialog"] #drawer-text')!;
    expect(box).toBeTruthy();
    if (value) {
      box.value = value;
      box.dispatchEvent(new Event('input'));
      await settle();
    }
    return box;
  }

  it('Back with text, then Cancel on the leave question: the drawer stays open with what was typed', async () => {
    await go('/other');
    await go('/review/1');
    const box = await openAndType('Half-written comment');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);

    await browserBack();

    expect(confirm).toHaveBeenCalledOnce();
    expect(TestBed.inject(Location).path()).toBe('/review/1');
    expect(page().open()).toBe(true);
    expect(box.isConnected).toBe(true);
    expect($<HTMLTextAreaElement>('[role="dialog"] #drawer-text')?.value).toBe('Half-written comment');
  });

  it('Back with text, then OK: the view is left and the drawer goes with it', async () => {
    await go('/other');
    await go('/review/1');
    await openAndType('Draft');
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    await browserBack();

    expect(TestBed.inject(Location).path()).toBe('/other');
    expect($('#other-view')).toBeTruthy();
    expect($('[role="dialog"]')).toBeNull();
  });

  it('Back that stays on the same view closes the drawer, and the button opens it again', async () => {
    await go('/review/1');
    await go('/review/2');
    const before = page();
    await openAndType('');

    await browserBack();

    expect(TestBed.inject(Location).path()).toBe('/review/1');
    expect(page()).toBe(before); // same component, reused by the router
    expect($('[role="dialog"]')).toBeNull();
    expect(page().open()).toBe(false);

    $('#open-drawer')!.click();
    await settle();
    expect($('[role="dialog"] #drawer-text')).toBeTruthy();
  });

  it('a close that does not come from the user keeps open in sync: the button opens it again', async () => {
    await go('/review/1');
    await openAndType('');
    const sheet = fixture.debugElement.query(By.directive(BrnSheet));

    sheet.injector.get(Dialog).closeAll();
    await settle();

    expect($('[role="dialog"]')).toBeNull();
    expect(page().open()).toBe(false);

    $('#open-drawer')!.click();
    await settle();
    expect($('[role="dialog"] #drawer-text')).toBeTruthy();
  });
});

/** A drawer as the cycle drawers build it: title, subtitle, body and a Cancel + primary footer. */
@Component({
  selector: 'qa-drawer-large-text',
  imports: [QaDrawerImports],
  template: `
    <qa-drawer [(open)]="open" title="Load results into QA" subtitle="Brings the results science programs have submitted into the current QA round.">
      <p id="drawer-body">Body</p>
      <div qaDrawerFooter class="contents">
        <button id="drawer-cancel" type="button">Cancel</button>
        <button id="drawer-primary" type="button">Load results</button>
      </div>
    </qa-drawer>
  `,
})
class LargeTextDrawer {
  readonly open = signal(true);
}

/**
 * Large text on a phone (200% on 390 × 844): the header and the stacked footer left ~230 px for the
 * content. jsdom has no layout or container queries, so this pins the class contract; the layout is
 * checked in the browser at 390 px with html{font-size:200%} and at 1440 px normal.
 */
describe('QaDrawer under large text', () => {
  /** The panel is under 36rem tall: rem grows with the text, so a phone at 200% gets there, 100% does not. */
  const SHORT = '[@container_qa-drawer_(max-height:36rem)]:';

  async function render() {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(LargeTextDrawer);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 30));
    await fixture.whenStable();
    const dialog = $('[role="dialog"]')!;
    expect(dialog).toBeTruthy();
    return dialog;
  }

  it('the header scrolls away with the body when the panel is short, and stays the dialog name', async () => {
    const dialog = await render();
    const title = dialog.querySelector('h2')!;
    const header = title.closest('.border-b')!;
    const scrollArea = header.parentElement!;
    const panel = dialog.querySelector('.qa-tokens')!;

    expect(panel.classList).toContain('@container-size/qa-drawer');
    // Header and body share one scroll area: below the threshold it scrolls, the body stops scrolling on its own.
    expect(scrollArea).not.toBe(panel);
    expect(scrollArea.classList).toContain(`${SHORT}overflow-y-auto`);
    const body = dialog.querySelector('#drawer-body')!.parentElement!;
    expect(body.parentElement).toBe(scrollArea);
    expect(body.classList).toContain(`${SHORT}overflow-visible`);
    // Normal text: the body keeps its own scroll, exactly as before.
    expect(body.classList).toContain('overflow-y-auto');
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)).toBe(title);
  });

  it('the footer stays pinned but compact: it wraps, never stacks in a fixed column, and has no fixed height', async () => {
    const dialog = await render();
    const footer = dialog.querySelector('#drawer-primary')!.closest('[qaDrawerFooter]')!.parentElement!;
    const classes = [...footer.classList];

    expect(classes).toContain('flex-wrap');
    expect(classes).not.toContain('flex-col');
    expect(classes.filter((c) => /^(\S+:)?h-(\d|\[)/.test(c))).toEqual([]);
    expect(classes).toContain(`${SHORT}py-3`);
    expect(classes).toContain(`${SHORT}[&_button]:grow`);
    expect(footer.parentElement).toBe(dialog.querySelector('.qa-tokens'));
  });

  it('the close button grows with the text (rem, 44 px tap target) and stays in its corner when the header scrolls', async () => {
    const dialog = await render();
    const close = dialog.querySelector<HTMLElement>('button[aria-label="Close"]')!;
    const icon = close.querySelector('svg')!;

    expect(icon.getAttribute('width')).toBeNull();
    expect(icon.getAttribute('height')).toBeNull();
    expect(icon.classList).toContain('size-4');
    for (const c of [...close.classList, ...icon.classList]) expect(c).not.toMatch(/\d+px/);
    expect(close.classList).toContain('size-7');
    expect(close.classList).toContain('before:-inset-2');
    // Normal text: on the header's corner (absolute on the panel), as before.
    expect(close.classList).toContain('absolute');
  });

  it('on a short panel the close button has its own sticky full-width strip, so it never covers the content', async () => {
    const dialog = await render();
    const close = dialog.querySelector<HTMLElement>('button[aria-label="Close"]')!;
    const strip = close.parentElement!;
    const scrollArea = dialog.querySelector('h2')!.closest('.border-b')!.parentElement!;

    // The strip is a direct child of the scroll area (full width of it), above the header, pinned to its top.
    expect(strip.parentElement).toBe(scrollArea);
    expect(strip.nextElementSibling).toBe(dialog.querySelector('h2')!.closest('.border-b'));
    for (const c of ['sticky', 'top-0', 'flex', 'justify-end', 'bg-(--surface-raised)', 'border-b']) expect(strip.classList).toContain(`${SHORT}${c}`);
    for (const c of ['absolute', 'w-auto', 'max-w-fit']) expect(strip.classList).not.toContain(`${SHORT}${c}`);
    // Normal text: the strip has no box, so the header looks as it always did.
    expect(strip.classList).toContain('contents');
    // Inside the strip the button takes its place in the row instead of floating over the content.
    expect(close.classList).toContain(`${SHORT}relative`);
    expect(close.classList).toContain(`${SHORT}before:inset-0`);
  });
});

/** @akili-spec changes/round-two-bring-in-choices (RBC-R-8: additive `afterClosed`, DD-10, P-16) */
@Component({
  selector: 'qa-drawer-after-closed',
  imports: [QaDrawerImports],
  template: `
    <qa-drawer [(open)]="open" title="Choose" (afterClosed)="closedCount.update((n) => n + 1)">
      <p id="after-closed-body">Body</p>
    </qa-drawer>
  `,
})
class AfterClosedPage {
  readonly open = signal(false);
  readonly closedCount = signal(0);
}

describe('QaDrawer afterClosed', () => {
  let fixture: ComponentFixture<AfterClosedPage>;

  async function settle() {
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 30));
    await fixture.whenStable();
  }

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    fixture = TestBed.createComponent(AfterClosedPage);
    fixture.autoDetectChanges();
    fixture.componentInstance.open.set(true);
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeTruthy();
  });

  it('emits once when the drawer is closed from code', async () => {
    fixture.componentInstance.open.set(false);
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(fixture.componentInstance.closedCount()).toBe(1);
  });

  it('emits once when the drawer is closed with Esc', async () => {
    document.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(fixture.componentInstance.open()).toBe(false);
    expect(fixture.componentInstance.closedCount()).toBe(1);
  });
});

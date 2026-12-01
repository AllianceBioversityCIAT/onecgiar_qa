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

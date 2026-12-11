import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { CommentsExportQuery } from '../../../core/api/assessment.models';
import { ApiError } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { CommentsExportDownload } from './comments-export-download';
import { ExportCommentsDrawer, ExportCommentsPreset } from './export-comments-drawer';

@Component({
  imports: [ExportCommentsDrawer],
  template: `<qa-export-comments-drawer [(open)]="open" [preset]="preset()" />`,
})
class Host {
  readonly open = signal(true);
  readonly preset = signal<ExportCommentsPreset>({ apiTimelineId: 29, timelineName: 'Official 2026', steps: ['Assessors', 'Programs', 'Lead assessors'] });
}

/** A download the test settles by hand, so the in-flight state can be seen. */
function controllable() {
  const calls: { id: number; query: CommentsExportQuery }[] = [];
  let settle: { resolve: () => void; reject: (e: unknown) => void } | null = null;
  const fake = {
    download: (id: number, query: CommentsExportQuery) => {
      calls.push({ id, query });
      return new Promise<void>((resolve, reject) => (settle = { resolve, reject }));
    },
  };
  return { fake, calls, settle: () => settle! };
}

describe('ExportCommentsDrawer (F-061)', () => {
  const toastErrors: string[] = [];
  let download: ReturnType<typeof controllable>;
  let worklistOptions: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    toastErrors.length = 0;
    download = controllable();
    worklistOptions = vi.fn(() =>
      of({
        programs: [{ id: 3, code: 'SP03', name: 'Sustainable Animal Systems' }],
        resultTypes: [{ key: 'KP', label: 'Knowledge product' }],
        statuses: [{ key: 'pending', label: 'Pending' }],
      }),
    );
    TestBed.configureTestingModule({
      providers: [
        { provide: AssessmentApi, useValue: { worklistOptions } },
        { provide: CommentsExportDownload, useValue: download.fake },
        { provide: Toasts, useValue: { error: (m: string) => toastErrors.push(m) } },
      ],
    });
  });

  async function render() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  const downloadButton = () =>
    [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Download .xlsx'))!;

  it('reads the filter options of that timeline from the worklist', async () => {
    await render();
    expect(worklistOptions).toHaveBeenCalledWith(29);
    expect(document.body.textContent).toContain('Official 2026');
    expect(document.body.textContent).not.toContain('Choose at least one field');
  });

  it('Download asks the server for the timeline; two taps make one call; the button spins while it runs', async () => {
    const fixture = await render();
    downloadButton().click();
    downloadButton().click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(download.calls).toEqual([
      { id: 29, query: { status: [], programId: [], resultTypeKey: [], step: undefined, includeDeleted: undefined } },
    ]);
    expect(downloadButton().getAttribute('aria-busy')).toBe('true');
    expect(downloadButton().disabled).toBe(true);
    download.settle().resolve();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance.open()).toBe(false);
  });

  it('a failure shows the server message in the drawer (role=alert, no toast hidden under it), which stays open', async () => {
    const fixture = await render();
    downloadButton().click();
    download.settle().reject(new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'The service is not available right now. Try again in a few minutes.' }));
    await fixture.whenStable();
    fixture.detectChanges();
    // No toast: the drawer is a CDK popover in the browser's top layer, so a toast would sit under it unseen
    // (seen in the harness, f061_toast_skeleton.mjs). The inline alert is the one message.
    expect(toastErrors).toEqual([]);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('Try again in a few minutes.');
    expect(fixture.componentInstance.open()).toBe(true);
    expect(downloadButton().getAttribute('aria-busy')).toBeNull();
  });

  it('sends the step position (1-based), not its index', async () => {
    const fixture = await render();
    fixture.componentInstance.preset.set({ apiTimelineId: 29, timelineName: 'Official 2026', steps: ['Assessors', 'Programs'], step: 2 });
    fixture.componentInstance.open.set(false);
    fixture.detectChanges();
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    downloadButton().click();
    expect(download.calls[0].query.step).toBe(2);
  });
});

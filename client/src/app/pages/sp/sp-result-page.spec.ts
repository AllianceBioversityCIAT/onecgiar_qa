import { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { RouterTestingHarness } from '@angular/router/testing';
import { BrnTooltip } from '@spartan-ng/brain/tooltip';
import {
  SP_API,
  meData,
  setupSpTesting,
  spErr,
  spOk,
  startSpSession,
  until,
} from '../../core/sp/sp-testing';
import type { SpField } from '../../core/api/sp.models';
import { SpContext } from './sp-context';
import { spComment, spResult } from './sp-fixtures';
import { SpResultPage } from './sp-result-page';

const RESULT_URL = `${SP_API}/sp/timelines/7/results/123`;

describe('SpResultPage', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;

  async function open(answer: object, status = 200): Promise<HTMLElement> {
    harness = await RouterTestingHarness.create();
    void harness.navigateByUrl('/sp/timelines/7/results/123');
    const req: TestRequest = await until(() => http.expectOne((r) => r.url === RESULT_URL));
    if (status === 200) req.flush(spOk(answer));
    else req.flush(answer, { status, statusText: 'x' });
    await settle();
    return harness.routeNativeElement as HTMLElement;
  }

  async function settle(): Promise<void> {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r, 0));
      // Not whenStable: a resource that is loading holds it until its request is flushed.
      harness.detectChanges();
    }
  }

  const el = () => harness.routeNativeElement as HTMLElement;
  const radio = (kind: string) =>
    el().querySelector<HTMLInputElement>(`input[type=radio][value=${kind}]`)!;
  const textarea = () => el().querySelector<HTMLTextAreaElement>('textarea');
  const submit = () =>
    [...el().querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('Save response'),
    )!;

  async function type(text: string): Promise<void> {
    const box = textarea()!;
    box.value = text;
    box.dispatchEvent(new Event('input'));
    await settle();
  }

  beforeEach(async () => {
    http = setupSpTesting(
      undefined,
      [],
      [{ path: 'timelines/:timelineId/results/:resultCode', component: SpResultPage }],
    );
    await startSpSession(http);
    TestBed.inject(SpContext).setMe(meData());
  });
  afterEach(() => http.verify());

  it('shows the header, the comment next to its field, and never an assessor', async () => {
    const page = await open(spResult());
    expect(page.querySelector('h1')?.textContent).toContain('Improved maize varieties');
    expect(page.textContent).toContain('The title does not say what changed.');
    expect(page.querySelector('[data-testid=sp-counts]')?.textContent?.trim()).toBe('0 / 1');
    const link = page.querySelector<HTMLAnchorElement>('a[target=_blank]')!;
    expect(link.href).toBe('https://reporting.example.org/result/123');
    expect(link.rel).toBe('noopener noreferrer');
    expect(page.textContent).not.toMatch(/by assessor|assessed by|nickname/i);
  });

  it('marks a core field with the Core tag (star hidden from readers) and leaves a non-core field without it', async () => {
    const page = await open(spResult());
    const card = (label: string) =>
      [...page.querySelectorAll('article')].find((a) => a.querySelector('h3')?.textContent?.trim() === label)!;

    const tag = card('Title').querySelector('.qa-tag--core');
    expect(tag?.textContent?.trim()).toBe('Core');
    expect(tag?.querySelector('svg.qa-star')?.getAttribute('aria-hidden')).toBe('true');
    expect(card('Description').querySelector('.qa-tag--core')).toBeNull();
    expect(card('Description').textContent).not.toContain('Core');
  });

  it('offers exactly Accept and Disagree (MG and Santi, 14-Dec): no Accept with comment, no Request clarification', async () => {
    await open(spResult());
    const radios = [...el().querySelectorAll<HTMLInputElement>('input[type=radio]')];
    expect(radios.map((r) => r.value)).toEqual(['accept', 'disagree']);
    const labels = radios.map((r) => r.closest('label')?.textContent?.replace(/\s+/g, ' ').trim());
    expect(labels[0]).toContain('Accept');
    expect(labels[0]).toContain('A note is optional.');
    expect(labels[1]).toContain('Disagree');
    expect(el().textContent).not.toContain('Request clarification');
    expect(el().textContent).not.toContain('Accept with comment');
  });

  it('Accept: the note is optional and labelled so; Accept with text sends accept_with_comment, trimmed', async () => {
    await open(spResult());
    radio('accept').click();
    await settle();
    const box = textarea()!;
    expect(box).not.toBeNull();
    expect(box.getAttribute('aria-required')).toBeNull();
    expect(el().querySelector(`label[for="${box.id}"]`)?.textContent).toContain('(optional)');
    await type('  Will fix it in Reporting.  ');
    submit().click();
    await settle();
    const req = http.expectOne(`${SP_API}/sp/comments/501/response`);
    expect(req.request.body).toEqual({ kind: 'accept_with_comment', body: 'Will fix it in Reporting.' });
    req.flush(spOk({ comment: spComment(), counts: { comments: 1, answered: 0 } }));
    await settle();
  });

  it('Accept sends no body; the comment and the counts update in place and focus lands on the response', async () => {
    await open(spResult());
    radio('accept').click();
    await settle();
    // Only blanks in the optional note: still a plain accept, no body.
    await type('   ');
    submit().click();
    await settle();

    const req = http.expectOne(`${SP_API}/sp/comments/501/response`);
    expect(req.request.body).toEqual({ kind: 'accept' });
    expect('body' in req.request.body).toBe(false);
    req.flush(
      spOk({
        comment: spComment({
          state: 'accepted',
          response: {
            id: 9,
            kind: 'accept',
            body: null,
            respondedBy: { name: 'Sam Program' },
            respondedAt: '2026-11-17T10:00:00.000Z',
          },
          history: [
            {
              id: 9,
              kind: 'accept',
              body: null,
              respondedBy: { name: 'Sam Program' },
              respondedAt: '2026-11-17T10:00:00.000Z',
            },
          ],
        }),
        counts: { comments: 1, answered: 1 },
      }),
    );
    await settle();

    expect(el().querySelector('[data-testid=sp-counts]')?.textContent?.trim()).toBe('1 / 1');
    expect(el().textContent).toContain('Accepted');
    expect(el().textContent).toContain('by Sam Program');
    expect(el().textContent).toContain('Response saved: Accepted.');
    expect(document.activeElement?.getAttribute('tabindex')).toBe('-1');
    expect(el().textContent).toContain('Change response');
  });

  it('Disagree needs a text: nothing is sent while it is empty, the error is announced, then it is sent trimmed', async () => {
    await open(spResult());
    radio('disagree').click();
    await settle();
    const box = textarea()!;
    expect(box.getAttribute('aria-required')).toBe('true');
    expect(el().querySelector(`label[for="${box.id}"]`)?.textContent).toContain('(required)');
    await type('   ');
    submit().click();
    await settle();
    http.expectNone(`${SP_API}/sp/comments/501/response`);
    expect(textarea()!.getAttribute('aria-invalid')).toBe('true');
    const error = el().querySelector('[id^=sp-response-body-error]');
    expect(error?.textContent?.trim()).toBe('Write why you disagree.');
    expect(error?.getAttribute('role')).toBe('alert');
    expect(textarea()!.getAttribute('aria-describedby')).toContain(error!.id);
    await type('  It matches the report.  ');
    // Counted as validated and sent: trimmed.
    expect(el().textContent).toContain('22 / 2000');
    submit().click();
    await settle();
    const req = http.expectOne(`${SP_API}/sp/comments/501/response`);
    expect(req.request.body).toEqual({ kind: 'disagree', body: 'It matches the report.' });
    req.flush(spOk({ comment: spComment(), counts: { comments: 1, answered: 0 } }));
    await settle();
  });

  it('a saved Accept with comment opens "Change response" on Accept with its note', async () => {
    const note = {
      id: 40,
      kind: 'accept_with_comment' as const,
      body: 'Fixed in Reporting.',
      respondedBy: { name: 'Sam Program' },
      respondedAt: '2026-11-17T10:00:00.000Z',
    };
    await open(spResult({}, [spComment({ state: 'accepted', response: note, history: [note] })]));
    expect(el().textContent).toContain('Accepted with comment');
    [...el().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Change response'))!.click();
    await settle();
    expect(radio('accept').checked).toBe(true);
    expect(textarea()?.value).toBe('Fixed in Reporting.');
  });

  it('tabbing past the empty text shows no error until it is changed or saved (UX-6)', async () => {
    await open(spResult());
    radio('disagree').click();
    await settle();
    const bodyError = () => el().querySelector('[id^=sp-response-body-error]')?.textContent?.trim() ?? '';
    textarea()!.dispatchEvent(new Event('focus'));
    textarea()!.dispatchEvent(new Event('blur'));
    await settle();
    expect(bodyError()).toBe('');
    expect(textarea()!.getAttribute('aria-invalid')).toBeNull();

    await type('x');
    await type('  ');
    textarea()!.dispatchEvent(new Event('blur'));
    await settle();
    expect(bodyError()).toBe('Write why you disagree.');
  });

  it('a clarification the assessor answered is the program\'s turn again: not "Answered", and the form is open', async () => {
    const ask = {
      id: 10,
      kind: 'request_clarification' as const,
      body: 'Which part?',
      respondedBy: { name: 'Sam Program' },
      respondedAt: '2026-11-17T10:00:00.000Z',
    };
    await open(
      spResult({}, [
        spComment({
          state: 'open',
          response: ask,
          history: [ask],
          clarifications: [
            {
              requestId: 10,
              question: 'Which part?',
              requestedAt: '2026-11-17T10:00:00.000Z',
              answer: { body: 'The second sentence.', answeredAt: '2026-11-18T10:00:00.000Z' },
            },
          ],
        }),
      ]),
    );
    expect(el().textContent).toContain('Clarification answered');
    // The old request still reads as such, but is no longer offered; nothing is chosen for the new answer.
    expect(el().querySelector('qa-sp-comment-thread [tabindex="-1"]')?.textContent).toContain('Clarification requested');
    expect(radio('accept')).not.toBeNull();
    expect(radio('accept').checked).toBe(false);
    expect(el().querySelector('input[type=radio][value=request_clarification]')).toBeNull();
    expect(el().textContent).toContain('The second sentence.');
  });

  it('a text over 2,000 characters is refused before sending', async () => {
    await open(spResult());
    radio('disagree').click();
    await settle();
    await type('x'.repeat(2001));
    submit().click();
    await settle();
    http.expectNone(`${SP_API}/sp/comments/501/response`);
    expect(el().textContent).toContain('Keep it to 2000 characters or fewer.');
  });

  it('a 400 on the body shows next to the field', async () => {
    await open(spResult());
    radio('disagree').click();
    await settle();
    await type('Because.');
    submit().click();
    await settle();
    http
      .expectOne(`${SP_API}/sp/comments/501/response`)
      .flush(
        spErr(400, 'VALIDATION_FAILED', 'Check the fields.', [
          { field: 'body', code: 'TOO_LONG', message: 'This text is too long.' },
        ]),
        {
          status: 400,
          statusText: 'x',
        },
      );
    await settle();
    expect(el().textContent).toContain('This text is too long.');
  });

  it('409 SP_COMMENT_NOT_RESPONDABLE shows the message', async () => {
    await open(spResult());
    radio('accept').click();
    await settle();
    submit().click();
    await settle();
    http
      .expectOne(`${SP_API}/sp/comments/501/response`)
      .flush(spErr(409, 'SP_COMMENT_NOT_RESPONDABLE', 'This comment can no longer be answered.'), {
        status: 409,
        statusText: 'x',
      });
    await settle();
    expect(el().querySelector('[role=alert]')?.textContent).toContain(
      'This comment can no longer be answered.',
    );
  });

  it('409 SP_STEP_CLOSED reloads the result read-only with the message', async () => {
    await open(spResult());
    radio('accept').click();
    await settle();
    submit().click();
    await settle();
    http
      .expectOne(`${SP_API}/sp/comments/501/response`)
      .flush(spErr(409, 'SP_STEP_CLOSED', 'The response period for programs is not open.'), {
        status: 409,
        statusText: 'x',
      });
    await settle();
    (await until(() => http.expectOne((r) => r.url === RESULT_URL))).flush(
      spOk(spResult({ writable: false, readOnlyReason: 'step_closed' })),
    );
    await settle();
    expect(el().textContent).toContain('The response period for programs is not open.');
    expect(el().querySelector('[data-testid=sp-read-only]')?.textContent).toContain(
      'Step 2 is closed. Responses are read-only.',
    );
    expect(el().querySelector('qa-sp-response-form')).toBeNull();
  });

  it('read-only before the step opens: no form, the opening date', async () => {
    await open(
      spResult({
        writable: false,
        readOnlyReason: 'step_not_open',
        step: {
          position: 2,
          name: 'Programs review',
          opensAt: '2026-11-21T09:00',
          closesAt: '2026-11-30T17:30',
          state: 'upcoming',
        },
      }),
    );
    expect(el().querySelector('qa-sp-response-form')).toBeNull();
    expect(el().querySelector('input[type=radio]')).toBeNull();
    expect(el().querySelector('[data-testid=sp-read-only]')?.textContent).toContain(
      'Responses open on 21 Nov 2026, 09:00 (Rome time).',
    );
  });

  it('Save without a choice announces the error and moves focus to the options', async () => {
    await open(spResult());
    submit().click();
    await settle();
    http.expectNone(`${SP_API}/sp/comments/501/response`);
    const describedBy = el().querySelector('fieldset')?.getAttribute('aria-describedby');
    const alert = el().querySelector(`[id="${describedBy}"]`);
    expect(alert?.textContent).toContain('Choose a response.');
    expect(alert?.getAttribute('aria-live')).toBe('assertive');
    expect(document.activeElement).toBe(radio('accept'));
  });

  it('the character counter counts the trimmed text, like the validation', async () => {
    await open(spResult());
    radio('disagree').click();
    await settle();
    await type('   ');
    expect(el().textContent).toContain('0 / 2000');
    await type(`  ${'x'.repeat(2000)}  `);
    expect(el().textContent).toContain('2000 / 2000');
    expect(el().textContent).not.toContain('Keep it to 2000 characters or fewer.');
  });

  it('comment dates show on the Rome clock', async () => {
    await open(spResult());
    // 09:00 UTC on 10 Nov 2026 is 10:00 in Rome (CET).
    expect(el().querySelector('qa-sp-comment-thread')?.textContent).toContain('10 Nov 2026, 10:00');
  });

  describe('two comments', () => {
    const answered = {
      id: 30,
      kind: 'disagree' as const,
      body: 'It is right.',
      respondedBy: { name: 'Sam Program' },
      respondedAt: '2026-11-12T08:00:00.000Z',
    };
    const twoComments = () =>
      spResult({}, [
        spComment(),
        spComment({ id: 502, body: 'Second remark.' }),
        spComment({
          id: 503,
          body: 'Third remark.',
          state: 'disagreed',
          response: answered,
          history: [answered],
        }),
      ]);
    const thread = (i: number) => el().querySelectorAll<HTMLElement>('qa-sp-comment-thread')[i];
    const radioIn = (i: number, kind: string) =>
      thread(i).querySelector<HTMLInputElement>(`input[type=radio][value=${kind}]`)!;
    const boxIn = (i: number) => thread(i).querySelector<HTMLTextAreaElement>('textarea');
    const button = (i: number, text: string) =>
      [...thread(i).querySelectorAll<HTMLButtonElement>('button')].find((b) =>
        b.textContent?.includes(text),
      )!;

    it("a 404 on one comment reloads the result but keeps the other forms' unsaved drafts", async () => {
      await open(twoComments());
      // Draft on the second comment.
      radioIn(1, 'disagree').click();
      await settle();
      boxIn(1)!.value = 'Half-written reason';
      boxIn(1)!.dispatchEvent(new Event('input'));
      // "Change response" open on the third, with a new draft.
      button(2, 'Change response').click();
      await settle();
      radioIn(2, 'accept').click();
      await settle();
      boxIn(2)!.value = 'Changed my mind';
      boxIn(2)!.dispatchEvent(new Event('input'));
      // The first comment's save fails with 404.
      radioIn(0, 'accept').click();
      await settle();
      button(0, 'Save response').click();
      await settle();
      http
        .expectOne(`${SP_API}/sp/comments/501/response`)
        .flush(spErr(404, 'SP_NOT_FOUND'), { status: 404, statusText: 'x' });
      await settle();
      (await until(() => http.expectOne((r) => r.url === RESULT_URL))).flush(spOk(twoComments()));
      await settle();

      expect(el().textContent).toContain('This comment is no longer available.');
      // The failed comment follows the server: nothing chosen.
      expect(radioIn(0, 'accept').checked).toBe(false);
      // The others keep what was typed.
      expect(radioIn(1, 'disagree').checked).toBe(true);
      expect(boxIn(1)?.value).toBe('Half-written reason');
      expect(radioIn(2, 'accept').checked).toBe(true);
      expect(boxIn(2)?.value).toBe('Changed my mind');
    });

    it('a draft is replaced when that comment changed on the server', async () => {
      await open(twoComments());
      radioIn(1, 'disagree').click();
      await settle();
      boxIn(1)!.value = 'Half-written reason';
      boxIn(1)!.dispatchEvent(new Event('input'));
      radioIn(0, 'accept').click();
      await settle();
      button(0, 'Save response').click();
      await settle();
      http
        .expectOne(`${SP_API}/sp/comments/501/response`)
        .flush(spErr(404, 'SP_NOT_FOUND'), { status: 404, statusText: 'x' });
      await settle();
      const other = { ...answered, id: 31, kind: 'accept' as const, body: null };
      (await until(() => http.expectOne((r) => r.url === RESULT_URL))).flush(
        spOk(
          spResult({}, [
            spComment(),
            spComment({
              id: 502,
              body: 'Second remark.',
              state: 'accepted',
              response: other,
              history: [other],
            }),
          ]),
        ),
      );
      await settle();
      // Someone else answered the second comment: it now shows that answer behind "Change response".
      expect(boxIn(1)).toBeNull();
      expect(button(1, 'Change response')).toBeDefined();
    });
  });

  describe('"Only fields with comments"', () => {
    const toggle = async () => {
      el().querySelector<HTMLElement>('[data-testid=sp-only-commented] [role=switch]')!.click();
      await settle();
    };
    const navLabels = () =>
      [...el().querySelectorAll('[data-testid=sp-section-nav] button')].map((b) =>
        b.textContent?.replace(/\s+/g, ' ').trim(),
      );

    it('hides sections with no commented field from the navigation too', async () => {
      const result = spResult();
      await open({
        ...result,
        sections: [
          ...result.sections,
          {
            key: 'impact',
            label: 'Impact',
            fields: [{ ...result.sections[0].fields[1], key: 'impact_area', label: 'Impact area' }],
          },
        ],
      });
      expect(navLabels().length).toBe(2);
      await toggle();
      expect(navLabels().length).toBe(1);
      expect(navLabels()[0]).toContain('General information');
      expect(el().querySelector('#sp-section-impact')).toBeNull();
      expect(el().textContent).not.toContain('Description');
    });

    it('shows an empty state when the result has no comments', async () => {
      await open(spResult({}, []));
      expect(el().querySelector('[data-testid=sp-empty]')).toBeNull();
      await toggle();
      expect(el().querySelector('[data-testid=sp-empty]')?.textContent).toContain(
        'No comments on this result yet.',
      );
      expect(navLabels().length).toBe(0);
      // The filter stays reachable to undo it.
      expect(el().querySelector('[data-testid=sp-only-commented] [role=switch]')).not.toBeNull();
    });
  });

  describe('Edit in the Reporting Tool (QA-21)', () => {
    // The address the server builds from SP_REPORTING_RESULT_URL (docs/sp-view/reporting-integration.md § 5).
    const REPORTING = 'https://reporting.cgiar.org/result/result-detail/123/general-information?phase=36';
    const base = spResult();
    const field = (key: string, label: string) => ({ ...base.sections[0].fields[1], key, label });
    const linked = (reportingUrl: string | null = REPORTING) =>
      spResult({
        header: { ...base.header, reportingUrl, resultType: { key: 'knowledge_product', label: 'Knowledge product' } },
        sections: [
          { ...base.sections[0], key: 'general_information' },
          { key: 'evidence', label: 'Evidence', fields: [field('evidence.links', 'Evidence links')] },
          { key: 'future_section', label: 'Future section', fields: [field('future.field', 'Future field')] },
        ],
        other: [field('legacy.key', 'legacy.key')],
      });
    const card = (label: string) =>
      [...el().querySelectorAll('article')].find((a) => a.querySelector('h3')?.textContent?.trim() === label)!;
    const pencil = (label: string) => card(label).querySelector<HTMLAnchorElement>('[data-testid=sp-edit-in-reporting]');
    const pencils = () => el().querySelectorAll('[data-testid=sp-edit-in-reporting]');

    it('puts a pencil next to each field that opens its section in the Reporting Tool, in a new tab', async () => {
      await open(linked());
      const title = pencil('Title')!;
      expect(title.href).toBe(REPORTING);
      expect(title.target).toBe('_blank');
      expect(title.rel).toBe('noopener noreferrer');
      expect(title.getAttribute('aria-label')).toBe('Edit "Title" in the Reporting Tool (opens in a new tab)');
      expect(pencil('Description')!.href).toBe(REPORTING);
      expect(pencil('Evidence links')!.href).toBe('https://reporting.cgiar.org/result/result-detail/123/evidences?phase=36');
      // In the field's header row, beside its label.
      expect(title.parentElement?.querySelector('h3')?.textContent?.trim()).toBe('Title');
      // The icon itself is decoration: the name comes from the label above.
      expect(title.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    });

    it('shows the same text as a tooltip, keeps a visible focus ring and a 44px target on phones', async () => {
      await open(linked());
      const node = harness.fixture.debugElement.query(By.css('article [data-testid=sp-edit-in-reporting]'));
      expect(node.injector.get(BrnTooltip).brnTooltip()).toBe('Edit "Title" in the Reporting Tool');
      const classes = (node.nativeElement as HTMLElement).className.split(/\s+/);
      expect(classes).toContain('focus-visible:shadow-(--focus-ring)');
      expect(classes).toContain('max-sm:size-[44px]');
    });

    it('no pencil where the section has no Reporting page (never a broken link)', async () => {
      await open(linked());
      expect(pencils().length).toBe(3);
      expect(pencil('Future field')).toBeNull();
      // "Other fields": keys the catalog lacks, no section.
      expect(pencil('legacy.key')).toBeNull();
    });

    it('no pencil at all without a Reporting link or with one of another shape', async () => {
      await open(linked(null));
      expect(pencils().length).toBe(0);
    });

    it('no pencil when the link is not a Reporting result address', async () => {
      await open(linked('https://reporting.example.org/result/123'));
      expect(pencils().length).toBe(0);
    });
  });

  describe('Accepted changes still to make in the Reporting Tool (MG, 14-Dec)', () => {
    const REMINDER = 'You accepted this comment: update it in the Reporting Tool';
    const base = spResult();
    const [title, description] = base.sections[0].fields;
    const answer = (id: number, kind: 'accept' | 'disagree') => ({
      id,
      kind,
      body: kind === 'accept' ? null : 'It is right.',
      respondedBy: { name: 'Sam Program' },
      respondedAt: '2026-11-17T10:00:00.000Z',
    });
    // The comment was written on the value the field still holds (the load snapshot).
    const answered = (id: number, fieldKey: string, value: unknown, kind: 'accept' | 'disagree' = 'accept') =>
      spComment({ id, fieldKey, state: kind === 'accept' ? 'accepted' : 'disagreed', valueCopy: { value }, response: answer(id, kind), history: [answer(id, kind)] });
    const card = (label: string) =>
      [...el().querySelectorAll('article')].find((a) => a.querySelector('h3')?.textContent?.trim() === label)!;
    const reminders = () => [...el().querySelectorAll('[data-testid=sp-update-reminder]')];
    const banner = () => el().querySelector('[data-testid=sp-update-banner]');

    it('each accepted field shows the reminder beside its pencil, and the notice on top counts them', async () => {
      await open(
        spResult({
          header: { ...base.header, reportingUrl: 'https://reporting.cgiar.org/result/result-detail/123/general-information', resultType: { key: 'knowledge_product', label: 'Knowledge product' } },
          sections: [
            {
              ...base.sections[0],
              key: 'general_information',
              fields: [
                { ...title, comments: [answered(501, 'title', title.value)] },
                { ...description, mode: 'assessed', comments: [answered(502, 'description', description.value)] },
              ],
            },
            { key: 'evidence', label: 'Evidence', fields: [{ ...description, key: 'evidence.links', label: 'Evidence links', mode: 'assessed', comments: [answered(503, 'evidence.links', description.value, 'disagree')] }] },
          ],
          counts: { comments: 3, answered: 3 },
        }),
      );
      expect(reminders().length).toBe(2);
      const reminder = card('Title').querySelector('[data-testid=sp-update-reminder]')!;
      expect(reminder.textContent?.replace(/\s+/g, ' ').trim()).toBe(REMINDER);
      // Same header row as the field label and the pencil.
      const row = card('Title').querySelector('h3')!.parentElement!.parentElement!;
      expect(row.contains(reminder)).toBe(true);
      expect(row.querySelector('[data-testid=sp-edit-in-reporting]')).not.toBeNull();
      // Disagreed: nothing to change in Reporting.
      expect(card('Evidence links').querySelector('[data-testid=sp-update-reminder]')).toBeNull();
      expect(banner()?.textContent?.replace(/\s+/g, ' ').trim()).toBe('You accepted comments on 2 fields: update them in the Reporting Tool.');
    });

    it('one field reads in the singular, with or without a pencil; nothing accepted, no notice', async () => {
      await open(spResult({ counts: { comments: 1, answered: 1 } }, [answered(501, 'title', title.value)]));
      expect(el().querySelector('[data-testid=sp-edit-in-reporting]')).toBeNull();
      expect(reminders().length).toBe(1);
      expect(banner()?.textContent?.replace(/\s+/g, ' ').trim()).toBe('You accepted a comment on 1 field: update it in the Reporting Tool.');
    });

    it('no reminder and no notice while nothing accepted waits', async () => {
      await open(spResult());
      expect(reminders().length).toBe(0);
      expect(banner()).toBeNull();
    });

    describe('changed in Reporting (QA-21)', () => {
      const text = (n: Element | null | undefined) => n?.textContent?.replace(/\s+/g, ' ').trim();
      const openWith = async (changedInReporting?: SpField['changedInReporting'], extra: Partial<SpField> = {}) => {
        const r = spResult({ counts: { comments: 1, answered: 1 } }, [answered(501, 'title', title.value)]);
        const fields = r.sections[0].fields.map((f, i) => (i === 0 ? { ...f, ...extra, ...(changedInReporting ? { changedInReporting } : {}) } : f));
        await open({ ...r, sections: [{ ...r.sections[0], fields }, ...r.sections.slice(1)] });
      };

      it('without the key it is the same as before: the reminder, no "Now in Reporting"', async () => {
        await openWith();
        expect(reminders().length).toBe(1);
        expect(el().querySelector('[data-testid=sp-now-in-reporting]')).toBeNull();
        expect(el().querySelector('[data-testid=sp-changed-in-reporting]')).toBeNull();
      });

      it('with the key and a value: no reminder, no notice, "Now in Reporting:" with the value and its labels', async () => {
        await openWith(
          { detectedAt: '2026-12-16T14:02:11.000Z', value: ['CENTER-05'], labels: { centers: { 'CENTER-05': 'CIAT' } } },
          { value: ['CENTER-01'], labels: { centers: { 'CENTER-01': 'IITA' } }, comments: [answered(501, 'title', ['CENTER-01'])] },
        );
        expect(reminders().length).toBe(0);
        expect(banner()).toBeNull();
        const now = card('Title').querySelector('[data-testid=sp-now-in-reporting]');
        expect(text(now)).toContain('Now in Reporting:');
        expect(text(now)).toContain('CIAT');
        expect(text(now)).not.toContain('CENTER-05');
        expect(text(now)).toContain('16 Dec 2026, 15:02');
      });

      it('the current value never borrows the element names paired with the OLD entries (same length, other entries)', async () => {
        await openWith(
          { detectedAt: '2026-12-16T14:02:11.000Z', value: [{ readiness_name: 'Replaced entry' }, { readiness_name: 'Second new entry' }] },
          {
            value: [{ readiness_name: 'Old entry' }, { readiness_name: 'Second old entry' }],
            entryElements: [{ resultId: 11, label: '11 - Old element A' }, { resultId: 12, label: '12 - Old element B' }],
            comments: [answered(501, 'title', [{ readiness_name: 'Old entry' }, { readiness_name: 'Second old entry' }])],
          },
        );
        const now = text(card('Title').querySelector('[data-testid=sp-now-in-reporting]'));
        expect(now).toContain('Replaced entry');
        expect(now).not.toContain('Old element');
        // The field's own value keeps its names: they do belong to it.
        expect(text(card('Title'))).toContain('Old element A');
      });

      it('with the key and no value (read only, Reporting down): no reminder, an honest "Updated in Reporting" with the date', async () => {
        await openWith({ detectedAt: '2026-12-16T14:02:11.000Z' });
        expect(reminders().length).toBe(0);
        expect(banner()).toBeNull();
        expect(el().querySelector('[data-testid=sp-now-in-reporting]')).toBeNull();
        expect(text(card('Title').querySelector('[data-testid=sp-changed-in-reporting]'))).toBe('Updated in Reporting on 16 Dec 2026, 15:02 (Rome time)');
      });
    });

    it('accepting a comment shows the reminder and the notice at once', async () => {
      await open(spResult({}, [spComment({ valueCopy: { value: title.value } })]));
      expect(reminders().length).toBe(0);
      radio('accept').click();
      await settle();
      submit().click();
      await settle();
      http
        .expectOne(`${SP_API}/sp/comments/501/response`)
        .flush(spOk({ comment: answered(501, 'title', title.value), counts: { comments: 1, answered: 1 } }));
      await settle();
      expect(reminders().length).toBe(1);
      expect(banner()?.textContent).toContain('1 field');
    });
  });

  it('404 shows the not-found state', async () => {
    await open(spErr(404, 'SP_NOT_FOUND'), 404);
    expect(el().querySelector('[data-testid=sp-not-found]')).not.toBeNull();
  });

  it('an admin sends programId on the result call', async () => {
    TestBed.inject(SpContext).setMe(meData({ isReportingAdmin: true, program: null }));
    TestBed.inject(SpContext).chooseProgram(102);
    harness = await RouterTestingHarness.create();
    void harness.navigateByUrl('/sp/timelines/7/results/123');
    const req = await until(() => http.expectOne((r) => r.url === RESULT_URL));
    expect(req.request.params.get('programId')).toBe('102');
    req.flush(spOk(spResult()));
    await settle();
  });
});

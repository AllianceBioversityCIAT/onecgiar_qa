// @akili-spec changes/lead-review-mg-feedback
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { toFieldErrors } from '../../common/validation.js';
import { DecideCommentBody } from './decide-comment.body.js';

// LRM-R-6, design 7.4: the body rule per decision. The same options as the
// global ValidationPipe; what the handler receives is the transformed instance.
async function judge(raw: Record<string, unknown>) {
  const instance = plainToInstance(DecideCommentBody, raw);
  const errors = await validate(instance, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return {
    fields: toFieldErrors(errors).map(({ field }) => field),
    body: instance.body ?? null,
  };
}

describe('DecideCommentBody: the body rule per decision (LRM-R-6)', () => {
  describe('agree_program: the body is optional', () => {
    it('accepts it omitted', async () => {
      expect(await judge({ decision: 'agree_program' })).toEqual({
        fields: [],
        body: null,
      });
    });

    it('accepts null', async () => {
      expect(await judge({ decision: 'agree_program', body: null })).toEqual({
        fields: [],
        body: null,
      });
    });

    it("accepts '' and reads it as no text", async () => {
      expect(await judge({ decision: 'agree_program', body: '' })).toEqual({
        fields: [],
        body: null,
      });
    });

    it('accepts blanks and reads them as no text', async () => {
      expect(await judge({ decision: 'agree_program', body: '   ' })).toEqual({
        fields: [],
        body: null,
      });
    });

    it('accepts a text and keeps it trimmed', async () => {
      expect(
        await judge({ decision: 'agree_program', body: ' Matches the evidence ' }),
      ).toEqual({ fields: [], body: 'Matches the evidence' });
    });

    it('accepts exactly 2,000 characters and refuses 2,001', async () => {
      expect(
        (await judge({ decision: 'agree_program', body: 'x'.repeat(2000) })).fields,
      ).toEqual([]);
      expect(
        (await judge({ decision: 'agree_program', body: 'x'.repeat(2001) })).fields,
      ).toEqual(['body']);
    });
  });

  describe('ppu_done: unchanged (optional, but an empty text stays refused)', () => {
    it('accepts it omitted or null', async () => {
      expect((await judge({ decision: 'ppu_done' })).fields).toEqual([]);
      expect((await judge({ decision: 'ppu_done', body: null })).fields).toEqual(
        [],
      );
    });

    it("refuses ''", async () => {
      expect((await judge({ decision: 'ppu_done', body: '' })).fields).toEqual([
        'body',
      ]);
    });

    it('refuses blanks', async () => {
      expect(
        (await judge({ decision: 'ppu_done', body: '   ' })).fields,
      ).toEqual(['body']);
    });

    it('accepts a text', async () => {
      expect(
        (await judge({ decision: 'ppu_done', body: 'Done' })).fields,
      ).toEqual([]);
    });
  });

  describe.each(['escalate', 'tpb_agree_program', 'tpb_agree_assessor'])(
    '%s: the body stays required',
    (decision) => {
      it('refuses it omitted, null, empty and blank', async () => {
        for (const raw of [
          { decision },
          { decision, body: null },
          { decision, body: '' },
          { decision, body: '   ' },
        ]) {
          expect((await judge(raw)).fields, JSON.stringify(raw)).toEqual([
            'body',
          ]);
        }
      });

      it('accepts a text and refuses 2,001 characters', async () => {
        expect((await judge({ decision, body: 'Reason' })).fields).toEqual([]);
        expect(
          (await judge({ decision, body: 'x'.repeat(2001) })).fields,
        ).toEqual(['body']);
      });
    },
  );

  // changes/lead-not-implemented-highlight (LNI-R-1): the Lead's not-implemented decision needs its text.
  describe('not_implemented: the body is required', () => {
    it('refuses it omitted, null, empty and blank', async () => {
      for (const raw of [
        { decision: 'not_implemented' },
        { decision: 'not_implemented', body: null },
        { decision: 'not_implemented', body: '' },
        { decision: 'not_implemented', body: '   ' },
      ]) {
        expect((await judge(raw)).fields, JSON.stringify(raw)).toEqual(['body']);
      }
    });

    it('accepts a text and refuses 2,001 characters', async () => {
      expect(
        (await judge({ decision: 'not_implemented', body: 'Reason' })).fields,
      ).toEqual([]);
      expect(
        (await judge({ decision: 'not_implemented', body: 'x'.repeat(2001) }))
          .fields,
      ).toEqual(['body']);
    });
  });
});

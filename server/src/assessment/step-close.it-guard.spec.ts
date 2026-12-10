// @akili-spec changes/round-one-shared-assessment
import { describe, expect, it } from 'vitest';
import { refuseScratchDatabase } from './step-close.it-guard.js';

// Pins the guard of the opt-in MySQL spec (G-1: never TEST, never PROD). No database is opened.
const at = (host: string, schema: string) =>
  `mysql://user:secret@${host}:3306/${schema}`;

describe('refuseScratchDatabase', () => {
  it.each(['qadb', 'qatest', 'x_test', 'test', 'qa_it_old', 'qa_prod_it_x'])(
    'refuses the schema %s even on localhost',
    (schema) => {
      expect(refuseScratchDatabase(at('localhost', schema))).not.toBeNull();
    },
  );

  it.each(['scratch_it', 'qa_it', 'QA_IT'])(
    'accepts the schema %s on localhost',
    (schema) => {
      expect(refuseScratchDatabase(at('localhost', schema))).toBeNull();
    },
  );

  it.each(['localhost', '127.0.0.1', '[::1]'])(
    'accepts scratch_it on %s',
    (host) => {
      expect(refuseScratchDatabase(at(host, 'scratch_it'))).toBeNull();
    },
  );

  it.each([
    '192.168.20.210', // the shared dev MySQL of docs/infrastructure.md
    'qatest.ciat.cgiar.org', // the TEST domain of docs/infrastructure.md
    'qa.cgiar.org', // the PROD domain
    'api.qa.cgiar.org',
    'db.example.internal',
  ])('refuses the host %s even with a scratch_it schema', (host) => {
    expect(refuseScratchDatabase(at(host, 'scratch_it'))).toMatch(/host/);
  });

  it('refuses a value that is not a URL', () => {
    expect(refuseScratchDatabase('not a url')).toMatch(/not a valid URL/);
  });

  it('never repeats the user or the password in its message', () => {
    const message = refuseScratchDatabase(at('192.168.20.210', 'qadb'));
    expect(message).not.toBeNull();
    expect(message).not.toContain('secret');
    expect(message).not.toContain('user:');
  });
});

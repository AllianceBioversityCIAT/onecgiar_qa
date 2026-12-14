import { parseAllowedOrigins, validateEnv } from './env.validation.js';

const VALID = {
  DATABASE_URL: 'mysql://u:p@localhost:3306/db',
  AWS_REGION: 'us-east-1',
  DYNAMODB_TABLE_NAME: 't',
  COGNITO_REGION: 'us-east-1',
  COGNITO_USER_POOL_ID: 'us-east-1_abc',
  COGNITO_CLIENT_ID: 'client',
  COGNITO_CLIENT_SECRET: 'secret',
  COGNITO_URL: 'https://example.auth.us-east-1.amazoncognito.com',
  ALLOWED_ORIGINS: 'https://qa.example.org',
  REPORTING_API_URL: 'https://reporting.example.org/api/',
  CLARISA_API_URL: 'https://clarisa.example.org/api/',
  CLARISA_API_KEY: 'key',
};

describe('validateEnv', () => {
  it('accepts a complete environment', () => {
    expect(validateEnv({ ...VALID })).toMatchObject(VALID);
  });

  it.each(Object.keys(VALID))('names %s when it is missing', (key) => {
    const env: Record<string, unknown> = { ...VALID };
    delete env[key];
    expect(() => validateEnv(env)).toThrow(key);
  });

  it('treats an empty value as missing', () => {
    expect(() => validateEnv({ ...VALID, COGNITO_CLIENT_ID: '' })).toThrow(
      'COGNITO_CLIENT_ID',
    );
  });

  it('names every missing auth variable at once', () => {
    expect(() => validateEnv({})).toThrow(
      /COGNITO_REGION.*COGNITO_USER_POOL_ID.*COGNITO_CLIENT_ID.*COGNITO_CLIENT_SECRET.*COGNITO_URL.*ALLOWED_ORIGINS/,
    );
  });

  it.each(['COGNITO_URL', 'COGNITO_USER_POOL_URL'])(
    'rejects a non-https %s (secrets travel to it)',
    (key) => {
      expect(() =>
        validateEnv({ ...VALID, [key]: 'http://cognito.example.com' }),
      ).toThrow(key);
    },
  );

  it('accepts the optional COGNITO_USER_POOL_URL when absent', () => {
    expect(() => validateEnv({ ...VALID })).not.toThrow();
  });

  it.each(['REPORTING_API_URL', 'CLARISA_API_URL'])(
    'rejects a non-https %s',
    (key) => {
      expect(() =>
        validateEnv({ ...VALID, [key]: 'http://catalog.example.com/api/' }),
      ).toThrow(`Invalid ${key}`);
    },
  );

  it.each(['DYNAMODB_ACCESS_KEY_ID', 'DYNAMODB_SECRET_ACCESS_KEY'])(
    'refuses %s alone, naming the missing partner',
    (key) => {
      const partner =
        key === 'DYNAMODB_ACCESS_KEY_ID'
          ? 'DYNAMODB_SECRET_ACCESS_KEY'
          : 'DYNAMODB_ACCESS_KEY_ID';
      expect(() => validateEnv({ ...VALID, [key]: 'x' })).toThrow(partner);
    },
  );

  it('accepts both DynamoDB keys together, or neither', () => {
    expect(() =>
      validateEnv({
        ...VALID,
        DYNAMODB_ACCESS_KEY_ID: 'id',
        DYNAMODB_SECRET_ACCESS_KEY: 'secret',
      }),
    ).not.toThrow();
    expect(() => validateEnv({ ...VALID })).not.toThrow();
  });

  it.each(['COGNITO_ADMIN_ACCESS_KEY_ID', 'COGNITO_ADMIN_SECRET_ACCESS_KEY'])(
    'refuses %s alone, naming the missing partner',
    (key) => {
      const partner =
        key === 'COGNITO_ADMIN_ACCESS_KEY_ID'
          ? 'COGNITO_ADMIN_SECRET_ACCESS_KEY'
          : 'COGNITO_ADMIN_ACCESS_KEY_ID';
      expect(() => validateEnv({ ...VALID, [key]: 'x' })).toThrow(partner);
    },
  );

  it('accepts both Cognito admin keys together, or neither (default chain)', () => {
    expect(() =>
      validateEnv({
        ...VALID,
        COGNITO_ADMIN_ACCESS_KEY_ID: 'id',
        COGNITO_ADMIN_SECRET_ACCESS_KEY: 'secret',
      }),
    ).not.toThrow();
    expect(() => validateEnv({ ...VALID })).not.toThrow();
  });

  it('rejects an http origin that is not localhost', () => {
    expect(() =>
      validateEnv({ ...VALID, ALLOWED_ORIGINS: 'http://evil.com' }),
    ).toThrow(/http:\/\/evil\.com/);
  });

  it('accepts http://localhost:4200 next to an https origin', () => {
    const env = validateEnv({
      ...VALID,
      ALLOWED_ORIGINS: 'https://qa.example.org, http://localhost:4200',
    });
    expect(env.ALLOWED_ORIGINS).toContain('localhost:4200');
  });
});

describe('parseAllowedOrigins', () => {
  it('splits, trims and ignores empty segments', () => {
    expect(
      parseAllowedOrigins(' https://a.org ,http://localhost:4200,, '),
    ).toEqual(['https://a.org', 'http://localhost:4200']);
  });

  it.each([
    '*',
    'http://evil.com',
    'http://localhost',
    'http://localhost.evil.com:4200',
    'http://127.0.0.1:4200',
    'https://a.org/',
    'https://a.org/path',
    'ftp://a.org',
    'not a url',
    'https://user@a.org',
  ])('rejects %s', (entry) => {
    expect(() => parseAllowedOrigins(entry)).toThrow(/ALLOWED_ORIGINS/);
  });

  it('rejects a list with no usable entry', () => {
    expect(() => parseAllowedOrigins(' , ')).toThrow(/ALLOWED_ORIGINS/);
  });
});

describe('notification settings (optional)', () => {
  const base = () => ({ ...VALID });
  it.each([
    ['NOTIFICATION_API_URL', 'http://reports.prms.cgiar.org/api/email'],
    ['NOTIFICATION_EMAIL_ENABLED', 'yes'],
    ['APP_URL', 'https://qa.cgiar.org/login'],
  ])('rejects an invalid %s', (key, value) => {
    expect(() => validateEnv({ ...base(), [key]: value })).toThrow(key);
  });

  it('accepts them valid, or absent', () => {
    expect(() => validateEnv(base())).not.toThrow();
    expect(() =>
      validateEnv({
        ...base(),
        NOTIFICATION_API_URL: 'https://reports.prms.cgiar.org/api/email',
        NOTIFICATION_EMAIL_ENABLED: 'false',
        APP_URL: 'https://qatest.ciat.cgiar.org',
      }),
    ).not.toThrow();
  });
});

describe('SP view settings (optional, P2-3911)', () => {
  const base = () => ({ ...VALID });
  const key = 'k'.repeat(32);

  it.each([
    ['SP_ACCESS_API_KEY', 'k'.repeat(31)],
    ['SP_REPORTING_RESULT_URL', 'http://reporting.example.org/r/{resultCode}'],
    ['SP_REPORTING_RESULT_URL', 'https://reporting.example.org/r/123'],
    ['SP_REPORTING_RESULT_URL', 'not a url {resultCode}'],
    [
      'SP_REPORTING_IPSR_RESULT_URL',
      'http://reporting.example.org/ipsr/{resultCode}',
    ],
    ['SP_REPORTING_IPSR_RESULT_URL', 'https://reporting.example.org/ipsr/123'],
  ])('rejects an invalid %s (%s)', (name, value) => {
    expect(() => validateEnv({ ...base(), [name]: value })).toThrow(name);
  });

  it('accepts them valid, empty, or absent', () => {
    expect(() => validateEnv(base())).not.toThrow();
    expect(() =>
      validateEnv({
        ...base(),
        SP_ACCESS_API_KEY: '',
        SP_REPORTING_RESULT_URL: '',
        SP_REPORTING_IPSR_RESULT_URL: '',
      }),
    ).not.toThrow();
    expect(() =>
      validateEnv({
        ...base(),
        SP_ACCESS_API_KEY: key,
        SP_REPORTING_RESULT_URL:
          'https://reporting.example.org/result/result-detail/{resultCode}/general-information',
      }),
    ).not.toThrow();
  });

  it('never puts the key value in the error', () => {
    const short = 'short-sp-key-value';
    expect(() => validateEnv({ ...base(), SP_ACCESS_API_KEY: short })).toThrow(
      /^(?!.*short-sp-key-value).*$/,
    );
  });
});

describe('validateEnv: RELEASE_SWEEP_INTERVAL_MS (P2-3910)', () => {
  it.each(['0', '1000', '60000', '86400000', 5000, ''])(
    'accepts %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID, RELEASE_SWEEP_INTERVAL_MS: value }),
      ).not.toThrow();
    },
  );

  it('accepts it unset', () => {
    expect(() => validateEnv({ ...VALID })).not.toThrow();
  });

  it.each([
    '-1',
    '1',
    '999',
    '20',
    '1.5',
    'abc',
    '60s',
    ' 1',
    '86400001',
    '1e3',
  ])('rejects %s, naming the variable', (value) => {
    expect(() =>
      validateEnv({ ...VALID, RELEASE_SWEEP_INTERVAL_MS: value }),
    ).toThrow('RELEASE_SWEEP_INTERVAL_MS');
  });
});

describe('validateEnv: PRESENCE_SWEEP_INTERVAL_MS (changes/review-live-presence H-2)', () => {
  it.each(['0', '1000', '300000', '86400000', 5000, ''])(
    'accepts %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID, PRESENCE_SWEEP_INTERVAL_MS: value }),
      ).not.toThrow();
    },
  );

  it.each(['-1', '1', '999', '1.5', 'abc', '5m', ' 1', '86400001', '1e3'])(
    'rejects %s, naming the variable',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID, PRESENCE_SWEEP_INTERVAL_MS: value }),
      ).toThrow('PRESENCE_SWEEP_INTERVAL_MS');
    },
  );
});

describe('validateEnv: RELEASE_BATCH_PAUSE_MS (round-one-shared-assessment, FR-8)', () => {
  it.each(['0', '1', '3000', '60000', 5000, ''])('accepts %s', (value) => {
    expect(() =>
      validateEnv({ ...VALID, RELEASE_BATCH_PAUSE_MS: value }),
    ).not.toThrow();
  });

  it.each(['-1', '1.5', 'abc', '3s', ' 1', '60001', '1e3'])(
    'rejects %s, naming the variable',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID, RELEASE_BATCH_PAUSE_MS: value }),
      ).toThrow('RELEASE_BATCH_PAUSE_MS');
    },
  );
});

describe('validateEnv: COGNITO_SSO_PROVIDER (optional)', () => {
  it.each(['CGIAR-AzureAD', 'CGIAR-Account'])('accepts %s', (value) => {
    expect(() =>
      validateEnv({ ...VALID, COGNITO_SSO_PROVIDER: value }),
    ).not.toThrow();
  });

  it('accepts it unset (the default CGIAR-AzureAD applies)', () => {
    expect(() => validateEnv({ ...VALID })).not.toThrow();
  });

  it.each([
    ['empty', ''],
    ['a space inside', 'CGIAR Account'],
    ['a leading space', ' CGIAR-Account'],
    ['a trailing newline', 'CGIAR-Account\n'],
    ['only spaces', '   '],
  ])('rejects %s, naming the variable', (_name, value) => {
    expect(() =>
      validateEnv({ ...VALID, COGNITO_SSO_PROVIDER: value }),
    ).toThrow('COGNITO_SSO_PROVIDER');
  });
});

// P2-4258: how QA names the Cognito accounts it creates.
describe('validateEnv: COGNITO_USERNAME_MODE (optional)', () => {
  it.each(['email', 'generated'])('accepts %s', (value) => {
    expect(() =>
      validateEnv({ ...VALID, COGNITO_USERNAME_MODE: value }),
    ).not.toThrow();
  });

  it('accepts it unset (the default email applies)', () => {
    expect(() => validateEnv({ ...VALID })).not.toThrow();
  });

  it.each([
    ['empty', ''],
    ['an unknown mode', 'uuid'],
    ['another case', 'Generated'],
    ['a trailing space', 'generated '],
  ])('rejects %s, naming the variable', (_name, value) => {
    expect(() =>
      validateEnv({ ...VALID, COGNITO_USERNAME_MODE: value }),
    ).toThrow('COGNITO_USERNAME_MODE');
  });
});

// @akili-spec escalation/round-2-live-result-list
describe('validateEnv: REPORTING_STATE_SWEEP_INTERVAL_MS', () => {
  it.each(['0', '1000', '3600000', '86400000', 5000, ''])(
    'accepts %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID, REPORTING_STATE_SWEEP_INTERVAL_MS: value }),
      ).not.toThrow();
    },
  );

  it.each(['999', '86400001', '-1', '1.5', 'abc', '1e3'])(
    'rejects %s, naming the variable',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID, REPORTING_STATE_SWEEP_INTERVAL_MS: value }),
      ).toThrow('REPORTING_STATE_SWEEP_INTERVAL_MS');
    },
  );
});

describe('validateEnv: STEP_CLOSE_SWEEP_INTERVAL_MS (round-one-shared-assessment)', () => {
  it.each(['0', '1000', '60000', '86400000', 5000, ''])(
    'accepts %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID, STEP_CLOSE_SWEEP_INTERVAL_MS: value }),
      ).not.toThrow();
    },
  );

  it.each([
    '-1',
    '1',
    '999',
    '20',
    '1.5',
    'abc',
    '60s',
    ' 1',
    '86400001',
    '1e3',
  ])('rejects %s, naming the variable', (value) => {
    expect(() =>
      validateEnv({ ...VALID, STEP_CLOSE_SWEEP_INTERVAL_MS: value }),
    ).toThrow('STEP_CLOSE_SWEEP_INTERVAL_MS');
  });
});

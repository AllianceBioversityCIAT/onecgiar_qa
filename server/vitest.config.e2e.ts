import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Dummy values so AppModule passes env validation. The MySQL pool and the
    // DynamoDB client connect lazily, so no real database is needed.
    env: {
      DATABASE_URL: 'mysql://test:test@localhost:3306/test',
      AWS_REGION: 'us-east-1',
      DYNAMODB_TABLE_NAME: 'test',
      COGNITO_REGION: 'us-east-1',
      COGNITO_USER_POOL_ID: 'us-east-1_test',
      COGNITO_CLIENT_ID: 'test-client',
      COGNITO_CLIENT_SECRET: 'test-secret',
      COGNITO_URL: 'https://qa-test.auth.us-east-1.amazoncognito.com',
      COGNITO_USER_POOL_URL: 'https://cognito-idp.test.invalid/',
      ALLOWED_ORIGINS: 'https://qa.example.org',
      REPORTING_API_URL: 'https://reporting.test.invalid/api/',
      CLARISA_API_URL: 'https://clarisa.test.invalid/api/',
      CLARISA_API_KEY: 'test-catalog-key',
      // e2e never reaches the Notification Microservice.
      NOTIFICATION_EMAIL_ENABLED: 'false',
      // Dummy values (both or neither): lets the OpenAPI test prove no key value leaks.
      COGNITO_ADMIN_ACCESS_KEY_ID: 'AKIATESTADMINKEY0000',
      COGNITO_ADMIN_SECRET_ACCESS_KEY: 'test-admin-secret-access-key',
      // The e2e Cognito fakes take the email as the username (P2-4258).
      COGNITO_USERNAME_MODE: 'email',
      // The release sweeper (P2-3910) stays off; a test that needs it turns it on.
      RELEASE_SWEEP_INTERVAL_MS: '0',
      // No pause between release sends (round-one-shared-assessment, FR-8): the e2e pause is injected anyway.
      RELEASE_BATCH_PAUSE_MS: '0',
      // The step-1 close sweeper (round-one-shared-assessment) stays off too; a test calls `StepCloseService.run(now)`.
      STEP_CLOSE_SWEEP_INTERVAL_MS: '0',
      // The Reporting-state sweeper (round-2-live-result-list) stays off too.
      REPORTING_STATE_SWEEP_INTERVAL_MS: '0',
      // SP view (P2-3911): a dummy key (>= 32 characters) and link template.
      SP_ACCESS_API_KEY: 'test-sp-access-key-0000000000000000',
      SP_REPORTING_RESULT_URL:
        'https://reporting.test.invalid/result/{resultCode}/general-information',
      SP_REPORTING_IPSR_RESULT_URL:
        'https://reporting.test.invalid/ipsr/{resultCode}/general-information',
    },
  },
});

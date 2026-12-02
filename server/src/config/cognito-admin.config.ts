import { registerAs } from '@nestjs/config';

/**
 * How QA names the Cognito accounts it creates (P2-4258). `email`: the email is
 * the `Username` (pools with `UsernameAttributes=[email]`: DEV, TEST, local).
 * `generated`: a random UUID is the `Username` and the email is only an
 * attribute (pools that use the email as an alias, like PROD's shared pool,
 * refuse an email-shaped `Username`).
 */
export const COGNITO_USERNAME_MODES = ['email', 'generated'] as const;
export type CognitoUsernameMode = (typeof COGNITO_USERNAME_MODES)[number];

export const cognitoAdminConfig = registerAs('cognitoAdmin', () => {
  // Local development only, and always both together (env validation). In
  // TEST/PROD they are absent and the SDK's default chain (the host's IAM role)
  // provides credentials. Read only here; never logged (FR-17).
  const accessKeyId = process.env.COGNITO_ADMIN_ACCESS_KEY_ID || undefined;
  const secretAccessKey =
    process.env.COGNITO_ADMIN_SECRET_ACCESS_KEY || undefined;
  // Validated in `validateEnv`; unset keeps the historical behaviour.
  const usernameMode: CognitoUsernameMode =
    process.env.COGNITO_USERNAME_MODE === 'generated' ? 'generated' : 'email';
  return {
    region: process.env.COGNITO_REGION!,
    userPoolId: process.env.COGNITO_USER_POOL_ID!,
    usernameMode,
    credentials:
      accessKeyId && secretAccessKey
        ? { accessKeyId, secretAccessKey }
        : undefined,
  };
});

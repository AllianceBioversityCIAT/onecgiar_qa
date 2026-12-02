import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import {
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AliasExistsException,
  UnsupportedUserStateException,
  UserNotFoundException,
  UsernameExistsException,
} from '@aws-sdk/client-cognito-identity-provider';
import { cognitoAdminConfig } from '../config/cognito-admin.config.js';
import { UpstreamUnavailableError } from './cognito-auth.client.js';

/** Timeout for every Cognito admin call (NFR-3). */
export const COGNITO_ADMIN_TIMEOUT_MS = 10_000;

/** Token of the SDK client, so tests (and the module) can supply it. */
export const COGNITO_IDP_CLIENT = Symbol('COGNITO_IDP_CLIENT');

/** The one SDK client method used here; the real `CognitoIdentityProviderClient` satisfies it. */
export interface CognitoIdpSender {
  send(
    command: AdminCreateUserCommand | AdminGetUserCommand,
    options?: { abortSignal?: AbortSignal },
  ): Promise<unknown>;
}

export interface CreateCognitoUserInput {
  email: string;
  givenName: string;
  familyName: string;
}

/** `created`: the account is new and Cognito emailed the temporary password. `existing_account`: nothing was written. */
export type CreateUserOutcome = 'created' | 'existing_account';

/** `not_applicable`: the user is already confirmed (or gone), so there is nothing to resend. */
export type ResendOutcome = 'resent' | 'not_applicable';

export interface CognitoAccount {
  /** Cognito `UserStatus`, e.g. `FORCE_CHANGE_PASSWORD`, `CONFIRMED`. */
  status?: string;
  /**
   * The account's real `Username` (P2-4258): a UUID when the pool names its
   * accounts or uses the email as an alias. Never logged (it identifies a person).
   */
  username?: string;
}

type Operation = 'AdminGetUser' | 'AdminCreateUser';

/** An AWS error name, only if it is a bare identifier: nothing else from the error can reach a log line. */
function errorName(error: unknown): string {
  const name = error instanceof Error ? error.name : undefined;
  return name !== undefined && /^\w{1,64}$/.test(name) ? name : 'unknown';
}

/** The SDK's `$metadata` of a service error; absent on network failures and timeouts. */
function metadataOf(error: unknown): {
  httpStatusCode?: unknown;
  requestId?: unknown;
} {
  const meta =
    typeof error === 'object' && error !== null && '$metadata' in error
      ? (error as { $metadata?: unknown }).$metadata
      : undefined;
  return typeof meta === 'object' && meta !== null ? meta : {};
}

/** The HTTP status AWS answered, only as a 3-digit number. */
function httpStatusOf(error: unknown): string {
  const status = metadataOf(error).httpStatusCode;
  return typeof status === 'number' && status >= 100 && status <= 599
    ? String(status)
    : 'none';
}

/** The AWS request id (for AWS support / CloudTrail), only if it is a bare token. */
function requestIdOf(error: unknown): string {
  const id = metadataOf(error).requestId;
  return typeof id === 'string' && /^[\w-]{1,64}$/.test(id) ? id : 'unknown';
}

const THROTTLED = new Set([
  'TooManyRequestsException',
  'LimitExceededException',
  'ThrottlingException',
]);
const PERMISSION = new Set([
  'AccessDeniedException',
  'NotAuthorizedException',
  'UnrecognizedClientException',
  'InvalidSignatureException',
  'ExpiredTokenException',
  'CredentialsProviderError',
]);

/**
 * Why an admin call failed, from the error name and status only (P2-4258: a
 * bare 503 hid that PROD's pool refuses an email-shaped `Username`).
 */
function failureReason(error: unknown): string {
  const name = errorName(error);
  if (name === 'AbortError' || name === 'TimeoutError') return 'timeout';
  if (THROTTLED.has(name)) return 'throttled';
  if (PERMISSION.has(name)) return 'permission';
  if (name === 'InvalidParameterException') return 'invalid_parameter';
  if (name === 'ResourceNotFoundException') return 'pool_not_found';
  const status = metadataOf(error).httpStatusCode;
  if (typeof status === 'number' && status >= 500) return 'upstream_error';
  if (typeof status !== 'number') return 'network';
  return 'refused';
}

/**
 * Adapter over the Cognito admin API (design § 7, DD-6): looks up, creates and
 * re-invites users of the shared pool, signed with IAM credentials. Failures
 * are either an expected outcome of the call (existing account, nothing to
 * resend) or `UpstreamUnavailableError` (503 `AUTH_SERVICE_UNAVAILABLE`, the
 * same class the login client throws). Logs the operation and the AWS error
 * name only (NFR-2).
 */
@Injectable()
export class CognitoAdminClient implements OnModuleInit {
  private readonly logger = new Logger(CognitoAdminClient.name);

  constructor(
    @Inject(cognitoAdminConfig.KEY)
    private readonly config: Pick<
      ConfigType<typeof cognitoAdminConfig>,
      'userPoolId'
    > &
      Partial<Pick<ConfigType<typeof cognitoAdminConfig>, 'usernameMode'>>,
    @Inject(COGNITO_IDP_CLIENT) private readonly idp: CognitoIdpSender,
  ) {}

  /** One line at startup: which username mode this environment runs (P2-4258). No personal data. */
  onModuleInit(): void {
    this.logger.log(`cognito_admin username_mode=${this.usernameMode}`);
  }

  private get usernameMode(): 'email' | 'generated' {
    return this.config.usernameMode === 'generated' ? 'generated' : 'email';
  }

  /**
   * `AdminGetUser`; `null` when the pool has no such user. Looked up by the
   * email: it is the username (`email` pools) or an alias of it, which
   * `AdminGetUser` accepts as well (both pools, P-4).
   */
  async getUser(email: string): Promise<CognitoAccount | null> {
    try {
      const output = (await this.call(
        new AdminGetUserCommand({
          UserPoolId: this.config.userPoolId,
          Username: email,
        }),
      )) as { UserStatus?: string; Username?: string };
      return { status: output.UserStatus, username: output.Username };
    } catch (error) {
      if (error instanceof UserNotFoundException) return null;
      throw this.unavailable('AdminGetUser', error);
    }
  }

  /**
   * The username Cognito wants for this email in calls that take the real one
   * (the `NEW_PASSWORD_REQUIRED` answer and its `SECRET_HASH`, a `RESEND`).
   * `email` mode: the email, no call. `generated` mode: the account's real
   * `Username` (`AdminGetUser` on the email alias); the email when the pool has
   * no such account, so the caller's own call is refused as before.
   */
  async cognitoUsername(email: string): Promise<string> {
    if (this.usernameMode === 'email') return email;
    const account = await this.getUser(email);
    return account?.username ?? email;
  }

  /**
   * `AdminCreateUser` with a verified email and the given names; Cognito emails
   * the temporary password. The `Username` is the email (`email` mode) or a
   * random UUID (`generated` mode, P2-4258). An account that already exists is
   * never touched (`UsernameExistsException`, or `AliasExistsException` when
   * the verified email already belongs to another account → `existing_account`).
   */
  async createUser(input: CreateCognitoUserInput): Promise<CreateUserOutcome> {
    try {
      await this.call(
        new AdminCreateUserCommand({
          UserPoolId: this.config.userPoolId,
          Username:
            this.usernameMode === 'generated' ? randomUUID() : input.email,
          UserAttributes: [
            { Name: 'email', Value: input.email },
            { Name: 'email_verified', Value: 'true' },
            // A user QA knows without a name (none yet) gets no empty attribute.
            ...(input.givenName
              ? [{ Name: 'given_name', Value: input.givenName }]
              : []),
            ...(input.familyName
              ? [{ Name: 'family_name', Value: input.familyName }]
              : []),
          ],
          DesiredDeliveryMediums: ['EMAIL'],
        }),
      );
      this.logger.log('cognito_admin op=AdminCreateUser outcome=created');
      return 'created';
    } catch (error) {
      if (
        error instanceof UsernameExistsException ||
        error instanceof AliasExistsException
      ) {
        this.logger.log(
          `cognito_admin op=AdminCreateUser outcome=existing_account error=${errorName(error)}`,
        );
        return 'existing_account';
      }
      throw this.unavailable('AdminCreateUser', error);
    }
  }

  /**
   * Re-sends the invitation: `AdminCreateUser` with `MessageAction: 'RESEND'`
   * (new temporary password, new validity window). A user who is no longer in
   * the invited state (`UnsupportedUserStateException`) or no longer exists is
   * `not_applicable`. `RESEND` needs the real username: in `generated` mode it
   * is looked up first (`AdminGetUser` on the email), P2-4258.
   */
  async resendInvitation(email: string): Promise<ResendOutcome> {
    let username = email;
    if (this.usernameMode === 'generated') {
      const account = await this.getUser(email);
      if (account?.username === undefined) {
        this.logger.log(
          'cognito_admin op=AdminCreateUser outcome=not_applicable error=UserNotFoundException',
        );
        return 'not_applicable';
      }
      username = account.username;
    }
    try {
      await this.call(
        new AdminCreateUserCommand({
          UserPoolId: this.config.userPoolId,
          Username: username,
          MessageAction: 'RESEND',
          DesiredDeliveryMediums: ['EMAIL'],
        }),
      );
      this.logger.log('cognito_admin op=AdminCreateUser outcome=resent');
      return 'resent';
    } catch (error) {
      if (
        error instanceof UnsupportedUserStateException ||
        error instanceof UserNotFoundException
      ) {
        this.logger.log(
          `cognito_admin op=AdminCreateUser outcome=not_applicable error=${errorName(error)}`,
        );
        return 'not_applicable';
      }
      throw this.unavailable('AdminCreateUser', error);
    }
  }

  private async call(
    command: AdminCreateUserCommand | AdminGetUserCommand,
  ): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      COGNITO_ADMIN_TIMEOUT_MS,
    );
    try {
      return await this.idp.send(command, { abortSignal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Throttling, 5xx, timeout, network, or a pool/IAM/parameter misconfiguration:
   * all are "Cognito unavailable" to the caller. The log says which (AWS name,
   * HTTP status, request id, classified reason), never the AWS message or the
   * email (NFR-2).
   */
  private unavailable(
    operation: Operation,
    error: unknown,
  ): UpstreamUnavailableError {
    this.logger.warn(
      `cognito_admin op=${operation} outcome=unavailable error=${errorName(error)} status=${httpStatusOf(error)} requestId=${requestIdOf(error)} reason=${failureReason(error)}`,
    );
    return new UpstreamUnavailableError();
  }
}

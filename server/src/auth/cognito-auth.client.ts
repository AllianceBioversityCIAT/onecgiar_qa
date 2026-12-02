import { createHmac } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { errorBody } from '../common/error-codes.js';
import { authConfig } from '../config/auth.config.js';

/** Timeout for every Cognito call (NFR-6). */
export const COGNITO_TIMEOUT_MS = 10_000;

/**
 * Hosted UI scopes. `profile` puts `given_name` / `family_name` in the SSO id
 * token; without it SSO users are stored with no name. The app client refused
 * `profile` on 2026-10-14 (P-18) and allows it since (verified 2026-11-05).
 */
export const SSO_SCOPES = 'openid email profile';

/** What a Cognito refusal means, per operation (response standard codes). */
export type RefusalCode =
  | 'AUTH_INVALID_CREDENTIALS'
  | 'AUTH_CHALLENGE_EXPIRED'
  | 'AUTH_SSO_CODE_INVALID'
  | 'AUTH_SESSION_EXPIRED';

/**
 * 4xx, a refused challenge or missing tokens: 401 with no detail on why (FR-4,
 * FR-13). The code says which step was refused; for a login it never tells
 * whether the email exists.
 */
export class InvalidCredentialsError extends UnauthorizedException {
  constructor(
    readonly code: RefusalCode = 'AUTH_INVALID_CREDENTIALS',
    /** The sanitized Cognito error name, for the caller's decision only (never sent to the client). */
    readonly upstreamType: string = 'unknown',
  ) {
    super(errorBody(code));
  }
}

/** The password-reset code is wrong or expired, or nothing can be reset for that email: 400, one answer for all. */
export class ResetCodeInvalidError extends BadRequestException {
  constructor() {
    super(errorBody('AUTH_RESET_CODE_INVALID'));
  }
}

/** `ForgotPassword`: `sent` = Cognito emailed a code (or pretends to); `refused` carries the Cognito error name. */
export type ForgotPasswordOutcome =
  { kind: 'sent' } | { kind: 'refused'; upstreamType: string };

/** The new password breaks the pool's password policy (`InvalidPasswordException`): 400. */
export class PasswordPolicyError extends BadRequestException {
  constructor() {
    super(errorBody('AUTH_PASSWORD_POLICY'));
  }
}

/** Timeout, 5xx, throttling or network failure: 503 (NFR-6). */
export class UpstreamUnavailableError extends ServiceUnavailableException {
  constructor() {
    super(errorBody('AUTH_SERVICE_UNAVAILABLE'));
  }
}

export interface CognitoTokens {
  accessToken: string;
  idToken: string;
  refreshToken: string;
}

export type LoginResult =
  | { kind: 'tokens'; tokens: CognitoTokens }
  | {
      kind: 'challenge';
      challengeName: 'NEW_PASSWORD_REQUIRED';
      session: string;
    };

export interface RefreshResult {
  accessToken: string;
  idToken: string;
  /** Present only when the app client rotates refresh tokens. */
  refreshToken?: string;
}

type Json = Record<string, unknown>;

/**
 * The username lookup of the first-login challenge (P2-4258), bound to
 * `CognitoAdminClient` in `AuthModule`. A token, not the class: that client
 * imports `UpstreamUnavailableError` from here (no import cycle).
 */
export const COGNITO_USERNAMES = Symbol('COGNITO_USERNAMES');
export interface CognitoUsernames {
  /** The username Cognito wants for this email in the challenge answer. */
  cognitoUsername(email: string): Promise<string>;
}

const isObject = (v: unknown): v is Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v !== '';

/**
 * The Cognito error name, from `__type` (user-pool API, possibly prefixed
 * `com.amazonaws…#`) or `error` (OAuth). Only a bare identifier is returned, so
 * nothing else from the body can reach a log line.
 */
function errorTypeOf(body: unknown): string {
  const raw = isObject(body) ? (body.__type ?? body.error) : undefined;
  return typeof raw === 'string'
    ? safeName(raw.split('#').pop() ?? '')
    : 'unknown';
}

/** A Cognito-supplied name, only if it is a bare identifier (NFR-7: nothing else reaches a log). */
function safeName(name: string): string {
  return /^\w{1,64}$/.test(name) ? name : 'unknown';
}

/** Cognito errors that mean "try later", not "wrong credentials". */
const THROTTLED = new Set([
  'TooManyRequestsException',
  'LimitExceededException',
]);

/**
 * Adapter over Cognito (design 7.2, DD-11): the user-pool API for password
 * login, the new-password challenge, refresh and revocation, and the Hosted UI
 * for SSO. Maps every failure to a typed error and never logs bodies, tokens,
 * passwords or the client secret (NFR-7, FR-17).
 */
@Injectable()
export class CognitoAuthClient {
  private readonly logger = new Logger(CognitoAuthClient.name);

  constructor(
    @Inject(authConfig.KEY)
    private readonly config: ConfigType<typeof authConfig>,
    /** Only for the challenge's real username (P2-4258); no other admin call from here. */
    @Inject(COGNITO_USERNAMES)
    private readonly admin: CognitoUsernames,
  ) {}

  /** `InitiateAuth USER_PASSWORD_AUTH`; the username is the email. */
  async loginCustom(email: string, password: string): Promise<LoginResult> {
    const refusal = 'AUTH_INVALID_CREDENTIALS';
    const body = await this.idp(refusal, 'InitiateAuth', {
      AuthFlow: 'USER_PASSWORD_AUTH',
      ClientId: this.config.cognito.clientId,
      AuthParameters: {
        USERNAME: email,
        PASSWORD: password,
        SECRET_HASH: this.secretHash(email),
      },
    });
    if (body.ChallengeName === 'NEW_PASSWORD_REQUIRED' && isStr(body.Session)) {
      return {
        kind: 'challenge',
        challengeName: 'NEW_PASSWORD_REQUIRED',
        session: body.Session,
      };
    }
    return {
      kind: 'tokens',
      tokens: this.tokens(body, 'InitiateAuth', refusal),
    };
  }

  /**
   * `RespondToAuthChallenge NEW_PASSWORD_REQUIRED`. With an email alias (PROD's
   * shared pool, `COGNITO_USERNAME_MODE=generated`) Cognito wants the account's
   * real username in `USERNAME` and in the `SECRET_HASH`, not the email the
   * person typed (P2-4258): it is looked up on the server by the email. In
   * `email` mode the email is used as before, with no extra call.
   */
  async completeNewPassword(
    email: string,
    newPassword: string,
    session: string,
  ): Promise<CognitoTokens> {
    const refusal = 'AUTH_CHALLENGE_EXPIRED';
    const username = await this.admin.cognitoUsername(email);
    const body = await this.idp(refusal, 'RespondToAuthChallenge', {
      ChallengeName: 'NEW_PASSWORD_REQUIRED',
      ClientId: this.config.cognito.clientId,
      Session: session,
      ChallengeResponses: {
        USERNAME: username,
        NEW_PASSWORD: newPassword,
        SECRET_HASH: this.secretHash(username),
      },
    });
    return this.tokens(body, 'RespondToAuthChallenge', refusal);
  }

  /**
   * `ForgotPassword` (self-service recovery): Cognito emails a verification
   * code to the account's verified email. A refusal (no such user, no password
   * to reset yet, no verified email) is returned, not thrown, so the caller
   * can answer the same way whatever the reason.
   */
  async forgotPassword(email: string): Promise<ForgotPasswordOutcome> {
    try {
      await this.idp('AUTH_INVALID_CREDENTIALS', 'ForgotPassword', {
        ClientId: this.config.cognito.clientId,
        Username: email,
        SecretHash: this.secretHash(email),
      });
      return { kind: 'sent' };
    } catch (err) {
      if (err instanceof InvalidCredentialsError) {
        return { kind: 'refused', upstreamType: err.upstreamType };
      }
      throw err;
    }
  }

  /** `ConfirmForgotPassword`: sets the new password with the emailed code. Any refusal but the policy is one 400. */
  async confirmForgotPassword(
    email: string,
    code: string,
    newPassword: string,
  ): Promise<void> {
    try {
      await this.idp('AUTH_INVALID_CREDENTIALS', 'ConfirmForgotPassword', {
        ClientId: this.config.cognito.clientId,
        Username: email,
        ConfirmationCode: code,
        Password: newPassword,
        SecretHash: this.secretHash(email),
      });
    } catch (err) {
      if (err instanceof InvalidCredentialsError) {
        throw new ResetCodeInvalidError();
      }
      throw err;
    }
  }

  /**
   * The Hosted UI authorize URL for the SSO provider of this environment
   * (`COGNITO_SSO_PROVIDER`, default `CGIAR-AzureAD`). Built locally; no call.
   */
  async providerUrl(redirectUri: string): Promise<string> {
    const url = new URL(`${this.hostedUi()}/oauth2/authorize`);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', this.config.cognito.clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('scope', SSO_SCOPES);
    url.searchParams.set('identity_provider', this.config.cognito.ssoProvider);
    return url.toString();
  }

  /** `POST /oauth2/token` (authorization code grant, HTTP Basic client auth). */
  async validateCode(
    code: string,
    redirectUri: string,
  ): Promise<CognitoTokens> {
    const { clientId, clientSecret } = this.config.cognito;
    const refusal = 'AUTH_SSO_CODE_INVALID';
    const body = await this.send(
      refusal,
      'oauth2/token',
      `${this.hostedUi()}/oauth2/token`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: clientId,
          code,
          redirect_uri: redirectUri,
        }).toString(),
      },
    );
    if (
      !isStr(body.access_token) ||
      !isStr(body.id_token) ||
      !isStr(body.refresh_token)
    ) {
      this.logger.warn('upstream_bad_body op=oauth2/token');
      throw new InvalidCredentialsError(refusal);
    }
    return {
      accessToken: body.access_token,
      idToken: body.id_token,
      refreshToken: body.refresh_token,
    };
  }

  /**
   * `InitiateAuth REFRESH_TOKEN_AUTH`. `username` is the id token's
   * `cognito:username` (DD-2): Cognito checks `SECRET_HASH` against it, so no
   * access token is needed.
   */
  async refresh(
    refreshToken: string,
    username: string,
  ): Promise<RefreshResult> {
    const refusal = 'AUTH_SESSION_EXPIRED';
    const body = await this.idp(refusal, 'InitiateAuth', {
      AuthFlow: 'REFRESH_TOKEN_AUTH',
      ClientId: this.config.cognito.clientId,
      AuthParameters: {
        REFRESH_TOKEN: refreshToken,
        SECRET_HASH: this.secretHash(username),
      },
    });
    const result = body.AuthenticationResult;
    if (
      !isObject(result) ||
      !isStr(result.AccessToken) ||
      !isStr(result.IdToken)
    ) {
      this.logger.warn('upstream_bad_body op=InitiateAuth');
      throw new InvalidCredentialsError(refusal);
    }
    return {
      accessToken: result.AccessToken,
      idToken: result.IdToken,
      ...(isStr(result.RefreshToken)
        ? { refreshToken: result.RefreshToken }
        : {}),
    };
  }

  /** `RevokeToken`: the refresh token (and the tokens it issued) stop working. */
  async revoke(refreshToken: string): Promise<void> {
    const { clientId, clientSecret } = this.config.cognito;
    await this.idp('AUTH_SESSION_EXPIRED', 'RevokeToken', {
      Token: refreshToken,
      ClientId: clientId,
      ClientSecret: clientSecret,
    });
  }

  private secretHash(username: string): string {
    const { clientId, clientSecret } = this.config.cognito;
    return createHmac('sha256', clientSecret)
      .update(username + clientId)
      .digest('base64');
  }

  private hostedUi(): string {
    return this.config.cognito.hostedUiUrl.replace(/\/+$/, '');
  }

  /** Tokens from an `AuthenticationResult`; anything else (another challenge) is a 401. */
  private tokens(body: Json, op: string, refusal: RefusalCode): CognitoTokens {
    const r = body.AuthenticationResult;
    if (
      isObject(r) &&
      isStr(r.AccessToken) &&
      isStr(r.IdToken) &&
      isStr(r.RefreshToken)
    ) {
      return {
        accessToken: r.AccessToken,
        idToken: r.IdToken,
        refreshToken: r.RefreshToken,
      };
    }
    this.logger.warn(
      `upstream_refused op=${op} reason=${isStr(body.ChallengeName) ? `challenge_${safeName(body.ChallengeName)}` : 'no_tokens'}`,
    );
    throw new InvalidCredentialsError(refusal);
  }

  private idp(refusal: RefusalCode, op: string, payload: Json): Promise<Json> {
    return this.send(refusal, op, this.config.cognito.userPoolUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-amz-json-1.1',
        'x-amz-target': `AWSCognitoIdentityProviderService.${op}`,
      },
      body: JSON.stringify(payload),
    });
  }

  /** One call; a refusal becomes `InvalidCredentialsError(refusal)`. */
  private async send(
    refusal: RefusalCode,
    op: string,
    url: string,
    init: RequestInit,
  ): Promise<Json> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), COGNITO_TIMEOUT_MS);
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      const text = await res.text();
      let body: unknown;
      try {
        body = text === '' ? {} : JSON.parse(text);
      } catch {
        body = undefined;
      }
      if (res.status >= 400) {
        // Cognito names the error in `__type` (user-pool API) or `error` (OAuth).
        const type = errorTypeOf(body);
        if (res.status >= 500 || THROTTLED.has(type)) {
          this.logger.warn(
            `upstream_unavailable op=${op} status=${res.status} type=${type}`,
          );
          throw new UpstreamUnavailableError();
        }
        this.logger.warn(
          `upstream_refused op=${op} status=${res.status} type=${type}`,
        );
        if (type === 'InvalidPasswordException')
          throw new PasswordPolicyError();
        throw new InvalidCredentialsError(refusal, type);
      }
      if (!isObject(body)) {
        this.logger.warn(`upstream_bad_body op=${op}`);
        throw new InvalidCredentialsError(refusal);
      }
      return body;
    } catch (err) {
      if (
        err instanceof InvalidCredentialsError ||
        err instanceof PasswordPolicyError ||
        err instanceof UpstreamUnavailableError
      ) {
        throw err;
      }
      this.logger.warn(
        `upstream_unavailable op=${op} reason=${controller.signal.aborted ? 'timeout' : 'network'}`,
      );
      throw new UpstreamUnavailableError();
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * The closed catalog of error codes the API returns (response standard, see
 * `api-response.ts`). Each code has its HTTP status and the message shown to
 * the user. These messages are the ONLY text an error response carries: never
 * an exception's own message, a driver or validation text, or anything from
 * an upstream body.
 *
 * Rules for messages: plain English UI copy, addressed to the user, saying
 * what happened and what to do next; no internals (no SQL, no class names,
 * no Cognito wording), and nothing that tells whether an account exists
 * before the password was proven (`AUTH_INVALID_CREDENTIALS`).
 *
 * Add a code here, never a free-text message in a controller. The front
 * branches on `code`; `message` is safe to show as is.
 */
export const ERROR_CATALOG = {
  // --- Generic (any route) -------------------------------------------------
  VALIDATION_FAILED: {
    status: 400,
    message: 'Some fields are missing or invalid. Check them and try again.',
  },
  MALFORMED_JSON: {
    status: 400,
    message: 'The request could not be read. Send a valid JSON body.',
  },
  BAD_REQUEST: { status: 400, message: 'The request is not valid.' },
  UNAUTHENTICATED: { status: 401, message: 'Sign in to continue.' },
  FORBIDDEN: {
    status: 403,
    message: 'You do not have permission to do this.',
  },
  NOT_FOUND: {
    status: 404,
    message: 'We could not find what you are looking for.',
  },
  CONFLICT: {
    status: 409,
    message:
      'This change conflicts with the current data. Refresh and try again.',
  },
  PAYLOAD_TOO_LARGE: { status: 413, message: 'The request is too large.' },
  UNSUPPORTED_MEDIA_TYPE: {
    status: 415,
    message: 'Send the request body as JSON.',
  },
  TOO_MANY_REQUESTS: {
    status: 429,
    message: 'Too many attempts. Wait a moment and try again.',
  },
  SERVICE_UNAVAILABLE: {
    status: 503,
    message:
      'The service is temporarily unavailable. Try again in a few minutes.',
  },
  INTERNAL_ERROR: {
    status: 500,
    message:
      'Something went wrong on our side. Try again; if it keeps happening, contact support and share the reference code.',
  },

  // --- Idempotency (keyed writes) -----------------------------------------
  IDEMPOTENCY_IN_PROGRESS: {
    status: 409,
    message:
      'This request is already being processed. Wait a moment and try again.',
  },
  IDEMPOTENCY_KEY_REUSED: {
    status: 422,
    message:
      'This request identifier was already used for a different request. Start the change again.',
  },

  // --- Auth: credentials and session --------------------------------------
  AUTH_INVALID_CREDENTIALS: {
    status: 401,
    message: 'Incorrect email or password.',
  },
  AUTH_SSO_CODE_INVALID: {
    status: 401,
    message:
      'The sign-in did not complete or has expired. Start the sign-in again.',
  },
  AUTH_CHALLENGE_EXPIRED: {
    status: 401,
    message:
      'The password change took too long or is no longer valid. Sign in again to restart it.',
  },
  AUTH_RESET_CODE_INVALID: {
    status: 400,
    message:
      'The verification code is wrong or has expired. Check the latest email we sent, or ask for a new code.',
  },
  AUTH_PASSWORD_POLICY: {
    status: 400,
    message:
      'The new password does not meet the requirements: at least 8 characters, with an uppercase letter, a lowercase letter, a number and a symbol.',
  },
  AUTH_SESSION_MISSING: {
    status: 401,
    message: 'You are not signed in. Sign in to continue.',
  },
  AUTH_SESSION_EXPIRED: {
    status: 401,
    message: 'Your session has expired. Sign in again.',
  },
  AUTH_TOKEN_INVALID: {
    status: 401,
    message: 'Your session is not valid or has expired. Sign in again.',
  },
  AUTH_LOGIN_INCOMPLETE: {
    status: 401,
    message:
      'The sign-in could not be completed. Try again; if it keeps happening, contact support.',
  },
  AUTH_SERVICE_UNAVAILABLE: {
    status: 503,
    message:
      'The sign-in service is not responding. Try again in a few minutes.',
  },

  // --- Auth: admission and access -----------------------------------------
  AUTH_USER_NOT_REGISTERED: {
    status: 403,
    message:
      'Your account is not registered in QA. Ask an administrator for access.',
  },
  AUTH_USER_INACTIVE: {
    status: 403,
    message: 'Your account is deactivated. Contact an administrator.',
  },
  AUTH_NO_ACTIVE_ROLES: {
    status: 403,
    message:
      'Your account has no active role in QA. Ask an administrator to assign one.',
  },
  AUTH_EMAIL_NOT_VERIFIED: {
    status: 403,
    message:
      'Your email address has not been verified. Contact an administrator.',
  },
  AUTH_EMAIL_CONFLICT: {
    status: 409,
    message:
      'This email is already linked to another account. Contact an administrator.',
  },
  AUTH_USER_NOT_ADMITTED: {
    status: 401,
    message:
      'Your access to QA is no longer active. Sign in again or contact an administrator.',
  },
  AUTH_PERMISSION_DENIED: {
    status: 403,
    message: 'You do not have permission to do this.',
  },
  AUTH_ORIGIN_NOT_ALLOWED: {
    status: 403,
    message:
      'This request was blocked because it did not come from the QA app.',
  },
  AUTH_REDIRECT_URI_NOT_ALLOWED: {
    status: 400,
    message: 'The sign-in return address is not allowed.',
  },

  // --- Users and roles -----------------------------------------------------
  USERS_INVALID_EMAIL: { status: 400, message: 'Enter a valid email address.' },
  USERS_DUPLICATE_USER: {
    status: 409,
    message: 'An account with this email already exists.',
  },
  USERS_UNKNOWN_ROLE: { status: 400, message: 'This role does not exist.' },
  USERS_SCOPE_MISMATCH: {
    status: 400,
    message:
      'This role needs a different scope (global, result type or program).',
  },
  USERS_DUPLICATE_ASSIGNMENT: {
    status: 409,
    message: 'This user already has this role in this scope.',
  },
  USERS_ROLE_CONFLICT: {
    status: 409,
    message:
      'A user cannot be both Assessor and Lead Assessor for the same result type. Remove one of the two roles and try again.',
  },
  USERS_ASSIGNMENT_NOT_FOUND: {
    status: 404,
    message: 'This role assignment does not exist.',
  },
  USERS_NOT_FOUND: { status: 404, message: 'This user does not exist.' },
  USERS_EMAIL_TAKEN: {
    status: 409,
    message:
      'A user with this email already exists. Open that user instead, or use a different email.',
  },
  USERS_NICKNAME_TAKEN: {
    status: 409,
    message:
      'This nickname is already used by another user. Choose a different nickname.',
  },
  USERS_NAME_LOCKED: {
    status: 409,
    message:
      'The name comes from the identity provider once the user has signed in, so it can no longer be edited here.',
  },
  USERS_INVITATION_NOT_APPLICABLE: {
    status: 409,
    message:
      'An invitation can only be sent to an active custom-account user who has no password yet, or whose sign-in account was removed. A user with a password can use "Forgot password?" on the sign-in page.',
  },
  USERS_LAST_ADMIN: {
    status: 409,
    message:
      'This change would leave QA without an active administrator. Make another user an administrator first.',
  },
  USERS_EXCLUSION_EXISTS: {
    status: 409,
    message: 'This program is already excluded for this user.',
  },
  USERS_EXCLUSION_NOT_FOUND: {
    status: 404,
    message: 'This program exclusion does not exist or is no longer active.',
  },
  USERS_EXCLUSION_NOT_MANUAL: {
    status: 409,
    message:
      'Only an exclusion added by an administrator can be removed. Dismiss an exclusion that comes from Reporting instead.',
  },
  USERS_EXCLUSION_NOT_REPORTING: {
    status: 409,
    message:
      'Only an exclusion that comes from Reporting can be dismissed. Remove an exclusion added by an administrator instead.',
  },

  // --- Cycles and timelines ------------------------------------------------
  CYCLES_NOT_FOUND: { status: 404, message: 'This cycle does not exist.' },
  CYCLES_YEAR_TAKEN: {
    status: 409,
    message:
      'A cycle for this year already exists. Open that cycle instead, or choose a different year.',
  },
  CYCLES_NOT_DRAFT: {
    status: 409,
    message: 'Only a draft cycle can be activated.',
  },
  CYCLES_CLOSED: {
    status: 409,
    message:
      'This cycle is closed, so its timelines and assignments can no longer change.',
  },
  TIMELINES_NOT_FOUND: {
    status: 404,
    message: 'This timeline does not exist.',
  },
  TIMELINES_NAME_TAKEN: {
    status: 409,
    message:
      'Another timeline in this cycle already has this name. Choose a different name.',
  },
  TIMELINES_VERSION_STALE: {
    status: 409,
    message:
      'Someone else changed this timeline. Reload it and make your change again.',
  },
  TIMELINES_IN_PROGRESS_UNCONFIRMED: {
    status: 409,
    message:
      'This change affects a step that is in progress. Confirm it to save.',
  },
  TIMELINES_USER_NOT_ELIGIBLE: {
    status: 409,
    message:
      'This user is inactive or does not hold the role this step needs. Choose another user.',
  },
  TIMELINES_ASSIGNMENT_NOT_FOUND: {
    status: 404,
    message: 'This assignment does not exist or was already removed.',
  },

  // --- Step-1 loads --------------------------------------------------------
  LOADS_WINDOW_CLOSED: {
    status: 409,
    message:
      'The loading window of this timeline has closed, so no new load can start.',
  },
  LOADS_ALREADY_RUNNING: {
    status: 409,
    message:
      'Another load in this cycle is still running. Wait for it to finish, then try again.',
  },
  // @akili-spec changes/round-one-shared-assessment (FR-11, design 6, 7.7, judgment W-4)
  LOAD_ROUND_ONE_OPEN: {
    status: 409,
    message:
      'Step 1 is still closing some results of this timeline. Wait a minute, then try again.',
  },
  // @akili-spec changes/move-ahead-early (MAE-R-2, design 6.2, 9)
  EARLY_STEP_NOT_PROGRAMS: {
    status: 409,
    message:
      'An early move can start only while the programs step is in progress. Use a normal load in any other step.',
  },
  EARLY_CELLS_NOT_READY: {
    status: 409,
    message:
      'Some chosen groups are not ready to move: a result is still waiting, or the group has no results back. Review the groups and try again.',
  },
  EARLY_NO_LEAD_STEP: {
    status: 409,
    message:
      'This timeline has no Lead assessors step, so results cannot be moved early.',
  },
  // @akili-spec changes/move-ahead-early-step-two (MAS-R-2, design 6.2, 9)
  EARLY_STEP_NOT_ASSESSORS: {
    status: 409,
    message:
      'Results can be moved to step 2 only while step 1 is in progress, and it is not in progress now.',
  },
  EARLY_NO_PROGRAMS_STEP: {
    status: 409,
    message:
      'This timeline has no programs step, so results cannot be moved to step 2.',
  },
  LOADS_NOT_FOUND: { status: 404, message: 'This load does not exist.' },
  LOADS_CATALOG_MISSING: {
    status: 409,
    message:
      "Reporting has no QA catalog for this cycle's year, so there are no results to load.",
  },
  // Spec assessment/ai-suggestions (FR-3): the admin AI routes say so instead of a silent no-op.
  AI_JOBS_DISABLED: {
    status: 409,
    message: 'AI disabled: no queue configured.',
  },

  // --- Field configuration -------------------------------------------------
  FIELD_CONFIG_CATALOG_MISSING: {
    status: 409,
    message: "No Reporting catalog exists for this cycle's year.",
  },
  FIELD_CONFIG_REVISION_STALE: {
    status: 409,
    message:
      'The draft changed after you reviewed it. Reload and review the changes again.',
  },
  FIELD_CONFIG_NOTHING_TO_PUBLISH: {
    status: 409,
    message: 'There are no changes to publish.',
  },

  // --- Assessment (step 1) -------------------------------------------------
  ASSESSMENT_NOT_FOUND: {
    status: 404,
    message: 'This result is not available to you in this timeline.',
  },
  ASSESSMENT_READ_ONLY: {
    status: 403,
    message: 'You can view this assessment but not change it.',
  },
  ASSESSMENT_STEP_CLOSED: {
    status: 409,
    message: 'This step is closed, so the assessment can no longer change.',
  },
  ASSESSMENT_FINISHED: {
    status: 409,
    message: 'This assessment is already finished and cannot change.',
  },
  ASSESSMENT_NO_FIELD_CONFIG: {
    status: 409,
    message:
      'No field configuration applies to this result yet. Ask an admin to publish one.',
  },
  ASSESSMENT_CORE_UNCOMMENTED: {
    status: 409,
    message:
      'Some core fields are not validated and have no comment. Validate them or comment on them before finishing.',
  },
  // @akili-spec changes/round-one-shared-assessment (FR-10, design 6, judgment W-4)
  ASSESSMENT_FIELDS_UNREVIEWED: {
    status: 409,
    message:
      'Some fields are still grey with no comment. Review them, or use Release as is.',
  },
  ASSESSMENT_NOT_UNFINISHED: {
    status: 409,
    message: 'This result is not waiting as not finished in round 1.',
  },
  // @akili-spec changes/reopen-step-one (FR-1, design 6, P-18)
  REOPEN_NOT_CLOSED: {
    status: 409,
    message: 'Step 1 of this timeline is not closed, so it cannot be reopened.',
  },
  REOPEN_STEP_TWO_STARTED: {
    status: 409,
    message:
      'Step 2 of this timeline has closed, or a later step has started, so step 1 cannot be reopened.',
  },
  REOPEN_PROGRAMS_RESPONDED: {
    status: 409,
    message:
      'A science program has already responded on this timeline, so step 1 cannot be reopened.',
  },
  REOPEN_ROUND_TWO_STARTED: {
    status: 409,
    message:
      'Round 2 has already started for this timeline, so step 1 cannot be reopened.',
  },
  ASSESSMENT_NOT_COMMENT_AUTHOR: {
    status: 403,
    message: 'Only the author of a comment can withdraw it.',
  },
  ASSESSMENT_COMMENT_NOT_OPEN: {
    status: 409,
    message: 'This comment can no longer be withdrawn.',
  },

  // --- Quick comments: edit and delete (F-006) ------------------------------
  ASSESSMENT_QUICK_COMMENT_NOT_FOUND: {
    status: 404,
    message: 'This quick comment no longer exists.',
  },
  ASSESSMENT_QUICK_COMMENT_NOT_OWNER: {
    status: 403,
    message:
      'Only the person who saved a quick comment can change or delete it.',
  },
  ASSESSMENT_QUICK_COMMENT_FIXED: {
    status: 409,
    message:
      'This is a standard quick comment of the QA platform and cannot be changed or deleted.',
  },
  ASSESSMENT_QUICK_COMMENT_DUPLICATE: {
    status: 409,
    message: 'This text is already in the list.',
  },

  // --- Round 2: the Lead Assessor (escalation/round-2) ----------------------
  ASSESSMENT_FIELD_NOT_CORE: {
    status: 409,
    message:
      'In round 2 you can only validate or comment on core fields. This field is for context only.',
  },
  ASSESSMENT_FIELD_ESCALATED: {
    status: 409,
    message:
      'This field is escalated and cannot be validated. Remove the escalation first.',
  },
  ASSESSMENT_DECISION_INVALID: {
    status: 409,
    message: 'This decision cannot be set on this comment.',
  },
  ASSESSMENT_CORE_UNDECIDED: {
    status: 409,
    message:
      'Some core fields are neither validated nor escalated. Validate them or escalate them before finishing.',
  },
  ASSESSMENT_CORE_COMMENT_UNDECIDED: {
    status: 409,
    message:
      'A round-1 comment on these fields has no decision yet. Agree with the program or escalate it before validating the field.',
  },
  ASSESSMENT_PPU_STEP_MISSING: {
    status: 409,
    message:
      'This timeline has no PPU step, so a not-implemented comment cannot be sent on. Ask an administrator to add the PPU step, or clear the not-implemented decision.',
  },
  ASSESSMENT_COMMENT_NOT_DELETABLE: {
    status: 409,
    message: 'This comment cannot be deleted.',
  },

  // --- AI suggestions (ai-suggestions) -------------------------------------
  AI_SUGGESTIONS_FORBIDDEN: {
    status: 403,
    message: 'AI suggestions are not available to your role.',
  },
  AI_SUGGESTION_NOT_FOUND: {
    status: 404,
    message:
      'This AI suggestion is not available for this result. Reload the result and try again.',
  },
  AI_EVENT_INVALID: {
    status: 400,
    message:
      'This use of the AI suggestion could not be recorded. Reload the result and try again.',
  },

  // --- Science Program view (P2-3911) --------------------------------------
  SP_ACCESS_DISABLED: {
    status: 503,
    message: 'Quality Assurance is not available right now. Try again later.',
  },
  SP_ACCESS_KEY_INVALID: {
    status: 401,
    message: 'This request could not be authenticated.',
  },
  SP_PROGRAM_UNKNOWN: {
    status: 400,
    message: 'This program is not in Quality Assurance yet.',
  },
  SP_CODE_INVALID: {
    status: 401,
    message:
      'This link has expired or was already used. Reload the page to get a new one.',
  },
  SP_SESSION_INVALID: {
    status: 401,
    message: 'Your session has expired. Reload the page to continue.',
  },
  SP_NOT_FOUND: {
    status: 404,
    message:
      'We could not find this result. Go back to the list and try again.',
  },
  SP_STEP_CLOSED: {
    status: 409,
    message:
      'The response period for programs is not open. You can still read the comments.',
  },
  SP_COMMENT_NOT_RESPONDABLE: {
    status: 409,
    message:
      'This comment can no longer be answered. Reload the result to see its current state.',
  },
  CLARIFICATION_NOT_PENDING: {
    status: 409,
    message:
      'There is no clarification waiting for an answer on this comment. Reload the result.',
  },
} as const satisfies Record<string, { status: number; message: string }>;

export type ErrorCode = keyof typeof ERROR_CATALOG;

export const ERROR_CODES = Object.keys(ERROR_CATALOG) as ErrorCode[];

export const isErrorCode = (value: unknown): value is ErrorCode =>
  typeof value === 'string' && Object.hasOwn(ERROR_CATALOG, value);

/**
 * The body a domain exception passes to its Nest base class:
 * `super(errorBody('AUTH_USER_NOT_REGISTERED'))`. The filter reads `code` and
 * takes status-independent text from the catalog only.
 */
export const errorBody = (code: ErrorCode) => ({
  code,
  message: ERROR_CATALOG[code].message,
});

/** The generic code for a status that no catalog code was given for. */
export function genericCodeFor(status: number): ErrorCode {
  switch (status) {
    case 400:
      return 'BAD_REQUEST';
    case 401:
      return 'UNAUTHENTICATED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 413:
      return 'PAYLOAD_TOO_LARGE';
    case 415:
      return 'UNSUPPORTED_MEDIA_TYPE';
    case 429:
      return 'TOO_MANY_REQUESTS';
    case 503:
      return 'SERVICE_UNAVAILABLE';
    default:
      return status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST';
  }
}

/** Per-field validation codes (`error.fields[].code`) and their messages. */
export const FIELD_ERRORS = {
  REQUIRED: () => 'This field is required.',
  INVALID_TYPE: () => 'This field has the wrong type.',
  INVALID_EMAIL: () => 'Enter a valid email address.',
  TOO_LONG: (max?: number) =>
    max === undefined
      ? 'This value is too long.'
      : `Must be at most ${max} characters.`,
  UNKNOWN_FIELD: () => 'This field is not allowed.',
  INVALID: () => 'This value is not valid.',
  OUT_OF_RANGE: () => 'This value is outside the allowed range.',
  CLOSES_BEFORE_OPENS: () =>
    'The closing date cannot be before the opening date.',
  OVERLAPS_PREVIOUS_STEP: () =>
    'This step must open after the previous step closes.',
  BEFORE_TODAY: () => 'This date cannot be in the past.',
  DST_HOUR: () =>
    'This time does not exist or happens twice in Rome on this day (daylight-saving change). Choose another time.',
  AUDIENCE_ORDER: () =>
    'Each audience can be used once, in the workflow order.',
  ROUND_SEQUENCE: () =>
    'Rounds start at 1 and either stay the same or go up by one.',
  ROUND_ABOVE_MAX: () => 'A timeline has at most 2 QA rounds.',
  FIRST_STEP_LOAD: () => 'The first step must require a load.',
  LOCKED: () => 'This can no longer be changed.',
  NOT_ASSESSED: () => 'Core and AI input can only be set on an assessed field.',
} as const;

export type FieldErrorCode = keyof typeof FIELD_ERRORS;

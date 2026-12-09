// @akili-spec changes/round-one-shared-assessment
import {
  addDays,
  dayOf,
  type RomeMinute,
} from '../admin-config/rome-date.js';
import type { EmailMessage } from '../notifications/email.client.js';
import {
  EMAIL_COLORS as C,
  EMAIL_FONT as FONT,
  escapeHtml as escape,
} from '../notifications/access-email.js';
import type { AuthorizationSubject } from '../users/authorization.service.js';
import { inScope, resolveAccess, type MembershipFacts } from './scope.js';

// The reminder of the step-1 close (spec changes/round-one-shared-assessment,
// design 7.4; FR-13; judgments W-2, W-3; premises P-12, P-13). Pure: no clock,
// no store, no email client. The moment is read on Rome date strings, the
// recipients come from the worklist's own access logic (`resolveAccess` and
// `inScope`, scope.ts), and the body is a function of its input.

/** FR-13: the reminder goes out this many calendar days before step 1 closes. */
export const REMINDER_DAYS_BEFORE_CLOSE = 3;

/**
 * The reminder moment of a step that closes at `closesAt` (design 7.4, judgment
 * W-2): the closing minute with its DATE moved back three calendar days in Rome
 * and the time unchanged (14 Dec 23:59 -> 11 Dec 23:59). It is a string
 * operation, never `closesAt - 72 h`: across a clock change 72 hours is a
 * different wall-clock time, 71 or 73 hours from the closing minute.
 */
export function reminderMoment(closesAt: RomeMinute): RomeMinute {
  return `${addDays(dayOf(closesAt), -REMINDER_DAYS_BEFORE_CLOSE)}${closesAt.slice(10)}` as RomeMinute;
}

/** An open round-1 result nobody signed off, as the reminder lists it. */
export interface ReminderResult {
  membershipId: number;
  resultCode: number;
  title: string | null;
  resultTypeKey: string;
  /** `timeline_results.program_clarisa_id`, the program the worklist scope reads. */
  programId: number;
}

/**
 * One user assigned to the timeline, as the worklist's access resolver reads
 * them: the roles of their active `timeline_users` rows and the same subject
 * `CurrentUserCache` builds (live grants, program scope, active exclusions).
 */
export interface ReminderPerson {
  userId: number;
  email: string;
  firstName: string | null;
  isActive: boolean;
  timelineRoles: readonly string[];
  subject: AuthorizationSubject;
}

export interface ReminderRecipient {
  person: ReminderPerson;
  /** The results the person covers that nobody signed off, by result code. */
  results: ReminderResult[];
}

/** What `inScope` reads about an open round-1 membership (`status = 'pending'`, not ended, round 1). */
function factsOf(result: ReminderResult): MembershipFacts {
  return {
    resultType: result.resultTypeKey,
    programId: result.programId,
    round: 1,
    status: 'pending',
    ended: false,
    endReason: null,
  };
}

/**
 * Who is reminded (design 7.4, judgment W-3, P-12): an active user with a
 * non-empty email who covers at least one of `results` the way the worklist
 * says. Coverage is `resolveAccess` (assignment on the timeline AND a live
 * grant, `roleCovers`, per-grant result types, program scope, exclusions)
 * judged by `inScope`, the predicate the worklist's SQL twins. The caller's
 * ADMIN answer is passed as `false` on purpose: an Admin reads every result in
 * the worklist, but that is not an assessor's scope and is no reason to email.
 * A user holds one entry however many roles they are assigned.
 */
export function reminderRecipients(
  people: readonly ReminderPerson[],
  results: readonly ReminderResult[],
): ReminderRecipient[] {
  const ordered = [...results].sort(
    (a, b) => a.resultCode - b.resultCode || a.membershipId - b.membershipId,
  );
  const out: ReminderRecipient[] = [];
  for (const person of [...people].sort((a, b) => a.userId - b.userId)) {
    if (!person.isActive || person.email.trim() === '') continue;
    const access = resolveAccess(person.subject, person.timelineRoles, false);
    if (access.reviewerRows.length === 0) continue;
    const covered = ordered.filter((result) =>
      inScope(access, factsOf(result)),
    );
    if (covered.length > 0) out.push({ person, results: covered });
  }
  return out;
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** `2026-12-14T23:59` -> `14 Dec 2026, 23:59 (Rome time)`; the string is read, no zone is applied. */
export function formatRomeMinute(minute: RomeMinute): string {
  const [year, month, day] = dayOf(minute).split('-') as [
    string,
    string,
    string,
  ];
  return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}, ${minute.slice(11)} (Rome time)`;
}

export interface ReminderEmailInput {
  email: string;
  firstName: string | null;
  timelineId: number;
  /** When step 1 closes. */
  closesAt: RomeMinute;
  /** Every result of the recipient, by result code. */
  results: readonly ReminderResult[];
  /** The QA web app origin; `null` = no links and no logo. */
  appUrl: string | null;
}

/** The link of one result: the review page of that result in that timeline. */
export function resultLink(
  appUrl: string,
  timelineId: number,
  resultCode: number,
): string {
  return `${appUrl}/results/${resultCode}?timeline=${timelineId}`;
}

/**
 * The reminder email (plain text + HTML, table layout). Pure: no I/O. It lists
 * every result of the recipient, each with its link (FR-13): none is left out.
 */
export function buildReminderEmail(input: ReminderEmailInput): EmailMessage {
  const total = input.results.length;
  const noun = total === 1 ? 'result' : 'results';
  const closes = formatRomeMinute(input.closesAt);
  const subject = `Step 1 of the QA assessment closes soon: ${total} ${noun} not signed off`;
  const greeting = input.firstName ? `Hello ${input.firstName},` : 'Hello,';
  const intro = `Step 1 of the QA assessment closes on ${closes}. You cover ${total} ${noun} that nobody has signed off yet.`;
  const label = (result: ReminderResult) =>
    result.title === null || result.title.trim() === ''
      ? `${result.resultCode}`
      : `${result.resultCode} — ${result.title}`;
  const link = (result: ReminderResult) =>
    input.appUrl === null
      ? null
      : resultLink(input.appUrl, input.timelineId, result.resultCode);
  const logo =
    input.appUrl === null ? null : `${input.appUrl}/logo-qa-white.png`;

  const text = [
    greeting,
    '',
    intro,
    '',
    ...input.results.map((result) => {
      const url = link(result);
      return `- ${label(result)}${url === null ? '' : `: ${url}`}`;
    }),
    '',
    'This is an automatic message from the QA Platform; please do not reply.',
  ].join('\n');

  const rows = input.results
    .map((result) => {
      const url = link(result);
      const name = escape(label(result));
      return `<tr><td style="padding:10px 16px;border-top:1px solid ${C.line};font-size:14px;line-height:1.5;">${
        url === null
          ? name
          : `<a href="${escape(url)}" style="color:${C.primary};text-decoration:none;font-weight:600;">${name}</a>`
      }</td></tr>`;
    })
    .join('');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${C.page};font-family:${FONT};color:${C.ink};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${C.card};border-radius:12px;overflow:hidden;border:1px solid ${C.line};">
<tr><td style="background:${C.bg};padding:24px 32px;">
${logo === null ? `<span style="color:#ffffff;font-size:18px;font-weight:700;">QA Platform</span>` : `<img src="${escape(logo)}" alt="QA Platform" height="32" style="display:block;height:32px;border:0;">`}
<div style="color:${C.mutedOnDark};font-size:12px;margin-top:8px;letter-spacing:.04em;text-transform:uppercase;">One CGIAR · Quality Assurance</div>
</td></tr>
<tr><td style="padding:32px;">
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${C.ink};">Step 1 closes soon</h1>
<p style="margin:0 0 12px;font-size:15px;line-height:1.6;">${escape(greeting)}</p>
<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:${C.ink};">${escape(intro)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${C.line};border-radius:8px;border-collapse:separate;margin:0 0 16px;"><tr><td style="padding:10px 16px;font-size:12px;font-weight:600;color:${C.mutedInk};text-transform:uppercase;letter-spacing:.04em;">Results not signed off</td></tr>${rows}</table>
</td></tr>
<tr><td style="padding:16px 32px;border-top:1px solid ${C.line};font-size:12px;line-height:1.5;color:${C.mutedInk};">
This is an automatic message from the QA Platform; please do not reply.
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  return { to: input.email, subject, text, html };
}

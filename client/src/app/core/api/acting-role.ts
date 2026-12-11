// @akili-spec admin/acts-as-reviewer
import { HttpInterceptorFn } from '@angular/common/http';
import { Service, Signal, inject, signal } from '@angular/core';
import type { Person } from './assessment.models';

/**
 * The QA Admin acting as a reviewer role (admin/acts-as-reviewer; front contract § 2.1 of
 * `docs/specs/assessment/step-1-assessment/front-contract.md`). The Admin picks a role on the review page of ONE
 * result; every assessment call of that result then carries `X-Acting-Role`, and the server builds the view and
 * accepts the writes as that role. With no pick there is no header and the Admin reads only, as before.
 *
 * Why an interceptor and not a parameter on each call: the header belongs to every assessment route of the
 * result (view, validations, comments, withdraw, decisions, delete, finish, quick comments, and the AI suggestions with their events), and a parameter would
 * change the signature of every `AssessmentApi` method and every caller. The pick lives in one root state and the
 * interceptor adds the header only to those routes, only for the result the pick was made on.
 */

/** The roles an Admin can act as: the four reviewer roles (TPB: P2-3916, PPU: P2-3917). The server offers them per result. */
export type ActingRole = 'ASSESSOR' | 'LEAD_ASSESSOR' | 'TPB' | 'PPU';

export const ACTING_ROLE_HEADER = 'X-Acting-Role';

export const ACTING_ROLE_LABELS: Readonly<Record<ActingRole, string>> = {
  ASSESSOR: 'Assessor',
  LEAD_ASSESSOR: 'Lead Assessor',
  TPB: 'TPB',
  PPU: 'PPU',
};

export interface ActingPick {
  readonly timelineId: number;
  readonly resultCode: number;
  readonly role: ActingRole;
}

/** The Admin's pick for the result open on the review page; `null` = reading only. */
@Service()
export class ActingRoleState {
  private readonly current = signal<ActingPick | null>(null);
  readonly pick = this.current.asReadonly();

  /** Acts as `role` on this result from the next call on; `null` goes back to reading only. */
  set(timelineId: number, resultCode: number, role: ActingRole | null): void {
    this.current.set(role === null ? null : { timelineId, resultCode, role });
  }

  /** Drops a pick made on another result: a pick never travels to the next result opened. */
  keepOnly(timelineId: number, resultCode: number): void {
    const pick = this.current();
    if (pick && (pick.timelineId !== timelineId || pick.resultCode !== resultCode)) this.current.set(null);
  }

  clear(): void {
    this.current.set(null);
  }
}

const RESULT_ROUTE = /\/timelines\/(\d+)\/results\/(\d+)\/(?:assessment|ai-suggestions)(?:\/|$)/;
const COMMENT_ROUTE = /\/assessment-comments\/\d+\/(?:withdraw|delete)$/;
const QUICK_ROUTE = /\/quick-comments$/;

/**
 * The role to send with a request to `url`, or `null`. Only the assessment routes the server reads the header on:
 * the result's own routes (`assessment/**` and `ai-suggestions/**`, for the picked result only), withdraw and delete of a comment, and quick comments. Never
 * the program's responses, the clarification answer, the worklist or any other API.
 */
export function actingRoleFor(url: string, pick: ActingPick | null): ActingRole | null {
  if (pick === null) return null;
  const path = url.split('?')[0];
  const result = RESULT_ROUTE.exec(path);
  if (result) {
    return Number(result[1]) === pick.timelineId && Number(result[2]) === pick.resultCode ? pick.role : null;
  }
  return COMMENT_ROUTE.test(path) || QUICK_ROUTE.test(path) ? pick.role : null;
}

/** Adds `X-Acting-Role` to the assessment calls of the result the Admin picked a role on. */
export const actingRoleInterceptor: HttpInterceptorFn = (req, next) => {
  const role = actingRoleFor(req.url, inject(ActingRoleState).pick());
  return role === null || req.headers.has(ACTING_ROLE_HEADER)
    ? next(req)
    : next(req.clone({ setHeaders: { [ACTING_ROLE_HEADER]: role } }));
};

const NO_NAMES: ReadonlyMap<number, string> = new Map();

/**
 * Where the labels read the reviewers' names from (F-055): the names of the one `ReviewerNames` service, which sets
 * itself here when the app starts. Null = no names, every label as before. Kept here, and not as an argument of every
 * mapper, so each page's `computed` that builds a label also follows the names when they arrive.
 */
const namesSource = signal<Signal<ReadonlyMap<number, string>> | null>(null);

/** Called by `ReviewerNames` only: the names the signed-in user may see (empty for anyone but a QA Admin), or `null`. */
export function setReviewerNamesSource(names: Signal<ReadonlyMap<number, string>> | null): void {
  namesSource.set(names);
}

/** The names the signed-in user may see beside the aliases, by user id; empty for anyone but a QA Admin. */
export function reviewerNames(): ReadonlyMap<number, string> {
  return namesSource()?.() ?? NO_NAMES;
}

/**
 * A reviewer as reviewers and admins see them: by nickname, and "Admin" when a QA Admin wrote it acting as a role
 * (`admin: true`). Never used on the program's pages, which carry no author.
 *
 * F-055 (Santi, 10-dic-2026): a reviewer without a nickname is still a person, so it reads "Assessor #<id>" (the API sends only `id` and
 * `nickname` between reviewers, FR-11: never a name or an email). `fallback` is for no person at all.
 *
 * F-055 (Yeck, 11-dic-2026): the QA Admin also sees the name, "First Last (alias)", or the name alone without an alias.
 * `names` are the ones the viewer may see (`reviewerNames()`: empty for anyone but an Admin, and until the Admin's
 * users list has loaded), so everyone else, and the Admin before the list lands, reads the label of before.
 */
export function reviewerLabel(person: Person | null | undefined, fallback = '—', names: ReadonlyMap<number, string> = reviewerNames()): string {
  if (!person) return fallback;
  const nickname = person.nickname?.trim() || null;
  const name = names.get(person.id)?.trim() || null;
  const who = name && nickname && nickname.toLowerCase() !== name.toLowerCase() ? `${name} (${nickname})` : name ?? nickname;
  if (person.admin) return who ? `Admin · ${who}` : 'Admin';
  return who ?? `Assessor #${person.id}`;
}

/** "A, B": every reviewer of a result in the order the server sends them (first action first); `fallback` when none. */
export function reviewersLabel(
  people: readonly Person[] | null | undefined,
  fallback = '—',
  names: ReadonlyMap<number, string> = reviewerNames(),
): string {
  return people?.length ? people.map((p) => reviewerLabel(p, fallback, names)).join(', ') : fallback;
}

import { DestroyRef, EnvironmentProviders, Service, computed, inject, provideEnvironmentInitializer } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { AccessControl } from '../access/access-control';
import { AuthSession } from '../auth/auth-session';
import { silentErrors } from '../http/request-context';
import { setReviewerNamesSource } from './acting-role';
import { UsersApi } from './users-api';
import type { UserSummary } from './users.models';

const NO_NAMES: ReadonlyMap<number, string> = new Map();

interface LoadedNames {
  /** The Admin the list was read for: the names are theirs only. */
  readonly owner: number;
  readonly names: ReadonlyMap<number, string>;
}

/** "First Last" by user id; a user without either name is left out (their label stays as before). */
function namesOf(users: readonly UserSummary[]): ReadonlyMap<number, string> {
  const names = new Map<number, string>();
  for (const u of users) {
    const name = [u.firstName, u.lastName].map((part) => part?.trim()).filter(Boolean).join(' ');
    if (name) names.set(u.id, name);
  }
  return names;
}

/**
 * F-055 (Yeck, 11-dic-2026): the QA Admin sees WHO assessed, "First Last (alias)" (`reviewerLabel`). The assessment API
 * sends reviewers by id and nickname only (FR-11: assessors never see each other's names), so the names come from the
 * Admin's own users list (`GET /users`, ADMIN only; same user ids as the assessment view), joined by id.
 *
 * - Only for a QA Admin, read once per signed-in Admin (every user: inactive and guests too, a past assessor may be one).
 * - Anyone else never asks for the list and gets no names; a sign-out or another user in the tab drops them.
 * - While the list is on its way, or when it fails, every label stays as before, silently (no toast).
 * - A person missing from the list (created after it was read) keeps the label of before.
 *
 * Started with the app (`provideReviewerNames()` in `app.config.ts`); it hands its names to the labels itself.
 */
@Service()
export class ReviewerNames {
  private readonly users = inject(UsersApi);
  private readonly session = inject(AuthSession);
  private readonly isAdmin = inject(AccessControl).isAdmin;

  /** The signed-in Admin's id, the only key the list is read for; `undefined` (no request) for anyone else. */
  private readonly admin = computed(() => (this.isAdmin() ? this.session.user()?.id : undefined));

  private readonly list = rxResource<LoadedNames, number | undefined>({
    params: () => this.admin(),
    stream: ({ params: owner }) =>
      this.users.listAll({ status: 'all', population: 'all' }, silentErrors()).pipe(
        map((all) => ({ owner, names: namesOf(all) })),
      ),
  });

  /** The names the signed-in user may see, by user id: the Admin's own list, else none. */
  readonly names = computed<ReadonlyMap<number, string>>(() => {
    const owner = this.admin();
    if (owner === undefined || !this.list.hasValue()) return NO_NAMES;
    const loaded = this.list.value();
    return loaded.owner === owner ? loaded.names : NO_NAMES;
  });

  constructor() {
    setReviewerNamesSource(this.names);
    inject(DestroyRef).onDestroy(() => setReviewerNamesSource(null));
  }
}

/** Starts `ReviewerNames` with the app, so every page that names a reviewer gets the Admin's names. */
export function provideReviewerNames(): EnvironmentProviders {
  return provideEnvironmentInitializer(() => void inject(ReviewerNames));
}

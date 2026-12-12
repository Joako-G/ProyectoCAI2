import { randomUUID } from 'node:crypto';
import { changedFields } from '../audit/audit.fields.js';
import type { AuditRecorder } from '../audit/audit.service.js';
import type { SessionStore } from '../auth/auth.session.js';
import { hashPassword } from './password.js';
import type { DisciplineIdLookup } from './discipline-lookup.js';
import type { UserChange, UserRepository, UserUpdateHooks, UserUpdateResult } from './user.repository.js';
import type { DemoUser, SafeUser, UserResult } from './user.types.js';
import { validDisciplineIds, validEmail, validName, validPassword, validRole, validUserUpdate } from './user.validation.js';

export interface UserService {
  list(): Promise<SafeUser[]>;
  create(input: unknown, actorId: string): Promise<UserResult>;
  /** `sessionId` is the session making the request: it stays when the actor changes their own password. */
  update(id: string, input: unknown, actorId: string, sessionId?: string): Promise<UserResult>;
  deactivate(id: string, actorId: string): Promise<UserResult>;
}

export function hasActiveHeadSecretary(users: readonly DemoUser[]): boolean {
  return users.some((user) => user.active && user.role === 'head_secretary');
}

/** Only teachers carry disciplines; a teacher without the stored field has none. */
export function disciplinesOf({ role, disciplineIds }: DemoUser): { disciplineIds?: string[] } {
  return role === 'teacher' ? { disciplineIds: disciplineIds ?? [] } : {};
}

export function toSafeUser(user: DemoUser): SafeUser {
  const { id, name, email, role, active } = user;
  return { id, name, email, role, active, ...disciplinesOf(user) };
}

export interface UserServiceOptions {
  audit: AuditRecorder;
  // Checks that assigned disciplines exist; without it no discipline can be assigned.
  disciplineLookup?: DisciplineIdLookup;
  // Ends the login sessions of an account that is deactivated or whose password changes.
  sessions?: Pick<SessionStore, 'revokeForUser'>;
}

export function createUserService(repository: UserRepository, { disciplineLookup, audit, sessions }: UserServiceOptions): UserService {
  type Assignment = { kind: 'not-teacher' } | { kind: 'invalid' } | { kind: 'valid'; ids: string[] };
  // "unknown": no lookup is configured. "skipped": the lookup was not needed (no ids sent, or the body sets a
  // non-teacher role), so the result must never decide a teacher assignment.
  type Existence = { kind: 'unknown' } | { kind: 'skipped' } | { kind: 'known'; ids: Set<string> };

  // Which of the ids exist. Without a lookup that is unknown, which is not the same as "none exist".
  async function resolveExisting(ids: readonly string[]): Promise<Existence> {
    if (!disciplineLookup) return { kind: 'unknown' };
    if (ids.length === 0) return { kind: 'known', ids: new Set() };
    return { kind: 'known', ids: new Set((await disciplineLookup.findByIds(ids)).map(({ id }) => id)) };
  }

  // A teacher's disciplines after "sent" (absent keeps "stored"). Stored ids that no longer exist are dropped
  // silently when the list is sent back; a new id that does not exist is invalid. When existence is unknown,
  // stored ids are kept and any new id is invalid.
  function assignDisciplines(sent: readonly string[] | undefined, stored: readonly string[], existence: Existence): Assignment {
    if (!sent) return { kind: 'valid', ids: [...stored] };
    if (existence.kind === 'skipped') throw new Error('Discipline existence was skipped for a teacher assignment');
    const ids = [...new Set(sent)];
    const exists = (id: string) => existence.kind === 'known' && existence.ids.has(id);
    if (ids.some((id) => !exists(id) && !stored.includes(id))) return { kind: 'invalid' };
    return { kind: 'valid', ids: existence.kind === 'known' ? ids.filter(exists) : ids };
  }

  // A database that cannot store the change answers like the file store did when it could not be written.
  async function stored<T>(write: () => Promise<T>): Promise<T | 'save-failed'> {
    try { return await write(); } catch { return 'save-failed'; }
  }

  // Deactivating ends every session of the account; a new password ends them too, except the one of a user changing their own.
  function endSessions(actorId: string, sessionId?: string): UserUpdateHooks | undefined {
    if (!sessions) return undefined;
    return {
      async afterUpdate(client, { previous, user }) {
        if (previous.active && !user.active) await sessions.revokeForUser(client, user.id);
        else if (previous.passwordHash !== user.passwordHash) await sessions.revokeForUser(client, user.id, user.id === actorId ? sessionId : undefined);
      },
    };
  }

  function updateResult(outcome: UserUpdateResult | 'save-failed'): UserResult {
    if (outcome === 'save-failed') return { ok: false, failure: 'save-failed' };
    return outcome.ok ? { ok: true, user: toSafeUser(outcome.user) } : { ok: false, failure: outcome.failure };
  }

  return {
    list: async () => (await repository.list()).map(toSafeUser),

    async create(input, actorId) {
      const { name, email, role, password, disciplineIds } = (input ?? {}) as Record<string, unknown>;
      if (!validName(name) || !validEmail(email) || !validRole(role) || !validPassword(password)) return { ok: false, failure: 'invalid' };
      if (disciplineIds !== undefined && !validDisciplineIds(disciplineIds)) return { ok: false, failure: 'invalid' };
      const assignment = role === 'teacher' ? assignDisciplines(disciplineIds ?? [], [], await resolveExisting(disciplineIds ?? [])) : { kind: 'not-teacher' as const };
      if (assignment.kind === 'invalid') return { ok: false, failure: 'invalid' };
      // Looked up first so a repeated address does not pay for a password hash; the unique index decides a race.
      const taken = await stored(() => repository.findByEmail(email.trim()));
      if (taken === 'save-failed') return { ok: false, failure: 'save-failed' };
      if (taken) return { ok: false, failure: 'duplicate-email' };
      const user: DemoUser = { id: randomUUID(), name: name.trim(), email: email.trim(), role, passwordHash: hashPassword(password), active: true, ...(assignment.kind === 'valid' ? { disciplineIds: assignment.ids } : {}) };
      const outcome = await stored(() => repository.insert(user));
      if (outcome === 'save-failed') return { ok: false, failure: 'save-failed' };
      if (!outcome.ok) return { ok: false, failure: outcome.failure };
      await audit.record({ actorId, action: 'create', entityType: 'user', entityId: user.id });
      return { ok: true, user: toSafeUser(user) };
    },

    async update(id, input, actorId, sessionId) {
      if (!(await repository.findById(id))) return { ok: false, failure: 'not-found' };
      const body = (input ?? {}) as Record<string, unknown>;
      if (!validUserUpdate(body)) return { ok: false, failure: 'invalid' };
      // The lookup runs first, and only when ids are sent and the body does not set a non-teacher role (decided from
      // the body alone, before the user is read); everything after it is one read and write in one transaction.
      const sent = validDisciplineIds(body.disciplineIds) ? body.disciplineIds : undefined;
      const bodySetsNonTeacherRole = validRole(body.role) && body.role !== 'teacher';
      const existence: Existence = sent && !bodySetsNonTeacherRole ? await resolveExisting(sent) : { kind: 'skipped' };
      const passwordHash = typeof body.password === 'string' ? hashPassword(body.password) : undefined;
      const change = (user: DemoUser): UserChange => {
        // `role` comes from the account as it is stored now, so writing it never reverts a concurrent role change.
        const role = validRole(body.role) ? body.role : user.role;
        const assignment = role === 'teacher' ? assignDisciplines(sent, user.disciplineIds ?? [], existence) : { kind: 'not-teacher' as const };
        if (assignment.kind === 'invalid') return { ok: false, failure: 'invalid' };
        const { disciplineIds: _previous, ...rest } = user;
        const updated: DemoUser = { ...rest, role, ...(assignment.kind === 'valid' ? { disciplineIds: assignment.ids } : {}) };
        if (typeof body.name === 'string') updated.name = body.name.trim();
        if (typeof body.email === 'string') updated.email = body.email.trim();
        if (typeof body.active === 'boolean') updated.active = body.active;
        if (passwordHash !== undefined) updated.passwordHash = passwordHash;
        return { ok: true, user: updated };
      };
      const outcome = await stored(() => repository.update(id, change, endSessions(actorId, sessionId)));
      if (outcome !== 'save-failed' && outcome.ok) {
        // Field names only. The password is named, never its value or hash.
        const fields = changedFields({ ...outcome.previous }, { ...outcome.user }, ['id', 'passwordHash']);
        if (typeof body.password === 'string') fields.push('password');
        await audit.record({ actorId, action: 'update', entityType: 'user', entityId: id, changedFields: fields.sort() });
      }
      return updateResult(outcome);
    },

    async deactivate(id, actorId) {
      const outcome = await stored(() => repository.update(id, (user) => ({ ok: true, user: { ...user, active: false } }), endSessions(actorId)));
      if (outcome !== 'save-failed' && outcome.ok) await audit.record({ actorId, action: 'deactivate', entityType: 'user', entityId: id });
      return updateResult(outcome);
    },
  };
}

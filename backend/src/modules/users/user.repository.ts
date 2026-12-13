import type { Queryable } from '../../database/transaction.js';
import type { DemoUser } from './user.types.js';

export type UserInsertResult = { ok: true } | { ok: false; failure: 'duplicate-email' };

/** What a change to an account decides: the account to store, or that the request does not fit the stored one. */
export type UserChange = { ok: true; user: DemoUser } | { ok: false; failure: 'invalid' };

export type UserUpdateResult =
  | { ok: true; previous: DemoUser; user: DemoUser }
  | { ok: false; failure: 'not-found' | 'invalid' | 'duplicate-email' | 'last-head-secretary' };

/** Runs inside the transaction of a stored change, after the account row was written; if it throws, the change is rolled back. */
export interface UserUpdateHooks {
  afterUpdate?(client: Queryable, change: { previous: DemoUser; user: DemoUser }): Promise<void>;
}

/**
 * The accounts as the users service, the login and the audit log need them. Every method that changes accounts is one
 * transaction, so a failed change leaves the accounts as they were.
 */
export interface UserRepository {
  /** Every account, in the order they were added. */
  list(): Promise<DemoUser[]>;
  findById(id: string): Promise<DemoUser | undefined>;
  /** Email addresses are compared ignoring case. */
  findByEmail(email: string): Promise<DemoUser | undefined>;
  /** Answers `duplicate-email` when another account has the address in any case. */
  insert(user: DemoUser): Promise<UserInsertResult>;
  /**
   * Reads the stored account under a lock, lets `change` decide the new one (it must be synchronous and free of side
   * effects), and stores it. A change that would leave no active head secretary, when there was one, is refused: two
   * simultaneous changes cannot both pass that check.
   */
  update(id: string, change: (current: DemoUser) => UserChange, hooks?: UserUpdateHooks): Promise<UserUpdateResult>;
  /** Gives the discipline to exactly these teacher accounts and takes it from every other teacher. */
  setDisciplineTeachers(disciplineId: string, teacherIds: readonly string[]): Promise<void>;
}

import { createHash, randomBytes } from 'node:crypto';
import type { Queryable } from '../../database/transaction.js';
import { toUser, userColumns } from '../users/pg-user.repository.js';
import { toAuthenticatedUser } from './auth.service.js';
import type { ResolvedSession, SessionStore } from './auth.session.js';

export interface SessionStoreOptions {
  /** A session unused for this long is gone. */
  idleSeconds?: number;
  /** `last_seen_at` moves forward only when it is older than this, so most requests do not write. */
  touchSeconds?: number;
}

/** What the table keeps of a token: the cookie value is never stored. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Login sessions in PostgreSQL (migration 108). The cookie carries a random token; the table keeps its SHA-256, so a copy
 * of the database cannot be used to sign in. A session ends after 12 hours without use, when the account is deactivated or
 * deleted, and when `revokeForUser` runs.
 */
export function createPgSessionStore(pool: Queryable, { idleSeconds = 12 * 3600, touchSeconds = 300 }: SessionStoreOptions = {}): SessionStore {
  return {
    async create(userId) {
      const token = randomBytes(32).toString('hex');
      await pool.query('INSERT INTO sessions (token_hash, user_id) VALUES ($1, $2)', [hashToken(token), userId]);
      // Expired rows are only deleted here, at login; `resolve` already ignores them.
      await pool.query('DELETE FROM sessions WHERE last_seen_at < now() - make_interval(secs => $1)', [idleSeconds]);
      return token;
    },

    // One statement: it finds the session with its active account and, in the same round trip, moves last_seen_at when due.
    async resolve(token): Promise<ResolvedSession | null> {
      if (!token) return null;
      const { rows } = await pool.query(
        `WITH live AS (
           SELECT token_hash, user_id, last_seen_at FROM sessions
           WHERE token_hash = $1 AND last_seen_at > now() - make_interval(secs => $2)
         ), touched AS (
           UPDATE sessions SET last_seen_at = now()
           WHERE token_hash IN (SELECT token_hash FROM live WHERE last_seen_at < now() - make_interval(secs => $3))
         )
         SELECT live.token_hash AS "sessionId", ${userColumns('u')}
         FROM live JOIN users u ON u.id = live.user_id WHERE u.active`,
        [hashToken(token), idleSeconds, touchSeconds],
      );
      const row = rows[0];
      return row ? { sessionId: row.sessionId, user: toAuthenticatedUser(toUser(row)) } : null;
    },

    async destroy(token) {
      await pool.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
    },

    async revokeForUser(client, userId, exceptSessionId) {
      await client.query('DELETE FROM sessions WHERE user_id = $1 AND ($2::text IS NULL OR token_hash <> $2)', [userId, exceptSessionId ?? null]);
    },
  };
}

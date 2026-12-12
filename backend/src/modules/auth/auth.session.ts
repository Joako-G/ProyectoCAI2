import type { Request, RequestHandler } from 'express';
import type { Queryable } from '../../database/transaction.js';
import type { AuthenticatedUser } from './auth.types.js';

export const SESSION_COOKIE = 'club_session';

export interface ResolvedSession {
  /** What identifies the session in the store (not the cookie value). */
  sessionId: string;
  user: AuthenticatedUser;
}

export interface SessionStore {
  /** Starts a session for the account and returns the token for the cookie. */
  create(userId: string): Promise<string>;
  /** The session and its active account, or null when the token is unknown, expired, or its account is inactive or gone. */
  resolve(token: string): Promise<ResolvedSession | null>;
  destroy(token: string): Promise<void>;
  /** Ends the sessions of an account, all or all but one. It runs on the given connection so it can join a transaction. */
  revokeForUser(client: Queryable, userId: string, exceptSessionId?: string): Promise<void>;
}

export function readSessionToken(request: Request): string | undefined {
  for (const pair of (request.headers.cookie ?? '').split(';')) {
    const separator = pair.indexOf('=');
    if (separator > 0 && pair.slice(0, separator).trim() === SESSION_COOKIE) return pair.slice(separator + 1).trim();
  }
  return undefined;
}

export type Authenticator = (request: Request) => AuthenticatedUser | null;

// What the session middleware found for each request: the session, or null.
const signedIn = new WeakMap<Request, ResolvedSession | null>();

/**
 * Resolves the session and its active account once per request, before any router, and remembers it for `authenticate`.
 * A request without the cookie asks nothing. A failure to resolve (the database is down) goes to the error handler: the
 * request is never treated as signed in, and never as signed out either.
 */
export function createSessionMiddleware(sessions: Pick<SessionStore, 'resolve'>): RequestHandler {
  return async (request, _response, next) => {
    try {
      const token = readSessionToken(request);
      signedIn.set(request, token ? await sessions.resolve(token) : null);
      next();
    } catch (error) {
      next(error);
    }
  };
}

/** Reads the user the session middleware resolved for this request; deactivated accounts lose access immediately. */
export const authenticate: Authenticator = (request) => signedIn.get(request)?.user ?? null;

/** The session this request came with, to keep it when the account's other sessions end. */
export function currentSessionId(request: Request): string | undefined {
  return signedIn.get(request)?.sessionId;
}

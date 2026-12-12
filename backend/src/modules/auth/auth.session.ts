import { randomBytes } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import type { AuthService } from './auth.service.js';
import type { AuthenticatedUser } from './auth.types.js';

export const SESSION_COOKIE = 'club_session';

/** In-memory sessions: they are lost when the server restarts. */
export interface SessionStore {
  create(userId: string): Promise<string>;
  get(token: string): Promise<string | undefined>;
  destroy(token: string): Promise<void>;
}

export function createSessionStore(): SessionStore {
  const sessions = new Map<string, string>();
  return {
    async create(userId) {
      const token = randomBytes(32).toString('hex');
      sessions.set(token, userId);
      return token;
    },
    get: async (token) => sessions.get(token),
    async destroy(token) { sessions.delete(token); },
  };
}

export function readSessionToken(request: Request): string | undefined {
  for (const pair of (request.headers.cookie ?? '').split(';')) {
    const separator = pair.indexOf('=');
    if (separator > 0 && pair.slice(0, separator).trim() === SESSION_COOKIE) return pair.slice(separator + 1).trim();
  }
  return undefined;
}

export type Authenticator = (request: Request) => AuthenticatedUser | null;

// What the session middleware found for each request: the signed-in user, or null.
const signedIn = new WeakMap<Request, AuthenticatedUser | null>();

/**
 * Resolves the signed-in user once per request, before any router, and remembers it for `authenticate`. A request without
 * the cookie asks nothing. A failure to resolve (the database is down) goes to the error handler: the request is never
 * treated as signed in, and never as signed out either.
 */
export function createSessionMiddleware(sessions: SessionStore, service: AuthService): RequestHandler {
  return async (request, _response, next) => {
    try {
      const token = readSessionToken(request);
      const userId = token ? await sessions.get(token) : undefined;
      signedIn.set(request, userId ? await service.getActiveUser(userId) : null);
      next();
    } catch (error) {
      next(error);
    }
  };
}

/** Reads the user the session middleware resolved for this request; deactivated accounts lose access immediately. */
export const authenticate: Authenticator = (request) => signedIn.get(request) ?? null;

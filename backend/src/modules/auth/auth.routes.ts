import { Router, type CookieOptions } from 'express';
import type { AuthService } from './auth.service.js';
import { capabilitiesFor } from './permissions.js';
import { SESSION_COOKIE, readSessionToken, type Authenticator, type SessionStore } from './auth.session.js';

export interface AuthRouterOptions {
  /** `Secure` cookie: only for an installation behind HTTPS, since the browser drops it over plain HTTP. */
  secure?: boolean;
}

export function createAuthRouter(service: AuthService, sessions: SessionStore, authenticate: Authenticator, { secure = false }: AuthRouterOptions = {}): Router {
  const router = Router();
  const cookieOptions: CookieOptions = { httpOnly: true, sameSite: 'lax', path: '/', secure };

  router.post('/login', async (request, response) => {
    const user = await service.login(request.body);
    if (!user) {
      response.status(401).json({ error: 'Invalid email or password' });
      return;
    }
    response.cookie(SESSION_COOKIE, await sessions.create(user.id), cookieOptions);
    response.json({ user, capabilities: capabilitiesFor(user.role) });
  });

  router.get('/me', (request, response) => {
    const user = authenticate(request);
    if (!user) {
      response.status(401).json({ error: 'Authentication required' });
      return;
    }
    response.json({ user, capabilities: capabilitiesFor(user.role) });
  });

  router.post('/logout', async (request, response) => {
    const token = readSessionToken(request);
    if (token) await sessions.destroy(token);
    response.clearCookie(SESSION_COOKIE, cookieOptions);
    response.status(204).end();
  });

  return router;
}

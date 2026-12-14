import { Router } from 'express';
import { currentSessionId, type Authenticator } from '../auth/auth.session.js';
import { createPublicCheckLimiter, type PublicCheckLimiter } from './public-check-limiter.js';
import type { AccessService } from './access.service.js';
import type { EntriesService } from './access.entries.js';
import type { GreetingBus } from './greeting.bus.js';
import { parseCheckBody, parseEntriesQuery } from './access.validation.js';

// Mounted behind requireCapability('access:check'). The DNI travels in the body, never in the URL, and is neither
// logged nor echoed. A check writes no audit entry: an identified entrance goes to the entry log instead.
export interface AccessRouterOptions {
  entries?: Pick<EntriesService, 'list'>;
  /** Present: GET /display-events streams its greetings to the public display. */
  greetings?: Pick<GreetingBus, 'subscribe'> & Partial<Pick<GreetingBus, 'subscribeEnrollment' | 'subscribeCheck' | 'publishCheck'>>;
  /** How often an idle stream sends a comment so proxies and browsers keep the connection open. */
  heartbeatMs?: number;
  /** Limits the checks that come from the public screen; tests inject one with a fake clock. */
  publicLimiter?: PublicCheckLimiter;
}

const DEFAULT_HEARTBEAT_MS = 25_000;

export function createAccessRouter(service: Pick<AccessService, 'check'>, authenticate: Authenticator, { entries, greetings, heartbeatMs = DEFAULT_HEARTBEAT_MS, publicLimiter = createPublicCheckLimiter() }: AccessRouterOptions = {}): Router {
  const router = Router();

  router.post('/check', async (request, response) => {
    const { dni, source } = parseCheckBody(request.body);
    const user = authenticate(request)!;
    // Only a check that comes from the public screen is limited; the staff's own checks never are.
    const limiterKey = `${currentSessionId(request) ?? user.id}|${request.ip ?? ''}`;
    if (source === 'public-screen') {
      const lockedMs = publicLimiter.begin(limiterKey);
      if (lockedMs > 0) {
        const retryAfterSeconds = Math.ceil(lockedMs / 1000);
        response.set('Retry-After', String(retryAfterSeconds)).status(429).json({ error: 'too_many_attempts', message: 'Too many attempts from the public screen', retryAfterSeconds });
        return;
      }
    }
    // The public screen is told a check is under way (no DNI in the message) and when it is over, whatever the outcome.
    greetings?.publishCheck?.({ type: 'start' });
    try {
      const answer = await service.check(dni, { method: 'dni', actorId: user.id });
      // An unknown DNI stays counted (the attempt was counted by `begin`); any identified member ends the streak.
      if (source === 'public-screen' && answer.reason !== 'not_found') publicLimiter.found(limiterKey);
      response.json(answer);
    } catch (error) {
      if (source === 'public-screen') publicLimiter.refund(limiterKey);
      throw error;
    } finally {
      greetings?.publishCheck?.({ type: 'end' });
    }
  });

  // The day's entries (RF-08). Without a database the log does not exist, so staff get a clear 503.
  router.get('/entries', async (request, response) => {
    const { date } = parseEntriesQuery(request.query);
    if (!entries) {
      response.status(503).json({ error: 'entries_unavailable', message: 'The entry log is not configured on this server' });
      return;
    }
    try {
      response.json(await entries.list(date));
    } catch (error) {
      // The driver's message can quote the connection; only its code is logged.
      const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : 'unknown';
      console.error(`Entry log read failed (code ${code})`);
      response.status(503).json({ error: 'entries_unavailable', message: 'The entry log is not available right now' });
    }
  });

  // Server-sent events for the public entrance display. Each message is a GreetingEvent: tone, kind and, for an identified member, who it is; never a DNI or an amount.
  // It needs no database. The headers keep proxies (Vite's in development, nginx in front) from buffering the stream.
  if (greetings) {
    router.get('/display-events', (request, response) => {
      response.status(200).set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      response.flushHeaders();
      // retry tells EventSource how long to wait before it reconnects on its own.
      response.write('retry: 3000\n: connected\n\n');
      const stop = greetings.subscribe((event) => {
        response.write(`event: greeting\ndata: ${JSON.stringify(event)}\n\n`);
      });
      // Only the public screen (opened with ?screen=public) counts as a place to guide an enrollment.
      const stopEnrollment = greetings.subscribeEnrollment?.(
        (event) => {
          response.write(`event: enrollment\ndata: ${JSON.stringify(event)}\n\n`);
        },
        { publicScreen: request.query.screen === 'public' },
      );
      const stopCheck = greetings.subscribeCheck?.((event) => {
        response.write(`event: dni-check\ndata: ${JSON.stringify(event)}\n\n`);
      });
      const heartbeat = setInterval(() => response.write(': ping\n\n'), heartbeatMs);
      request.on('close', () => {
        clearInterval(heartbeat);
        stop();
        stopEnrollment?.();
        stopCheck?.();
        stopCheck?.();
      });
    });
  }

  return router;
}

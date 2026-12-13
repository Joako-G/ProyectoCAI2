import express, { type RequestHandler, type Response } from 'express';
import { basename, relative, resolve, sep } from 'node:path';
import { apiNotFound } from './error-handler.js';
import { NotFoundError } from '../shared/errors.js';

// The hashed files that the build writes under assets/ never change under the same name.
const ONE_YEAR_SECONDS = 31_536_000;

// Address prefixes that belong to the API: they are answered by their routers and are never the page.
const API_PREFIXES = ['/auth', '/users', '/health'];

function noStore(response: Response): void {
  response.setHeader('Cache-Control', 'no-store');
}

/** The decoded path when it is safe to look up; undefined for an undecodable one or one that climbs, hides a NUL or uses a backslash. */
function safePath(urlPath: string): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return undefined;
  }
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.split('/').includes('..')) return undefined;
  return decoded;
}

/**
 * Serves the built screens: the files as they are, and `index.html` for any other page address, so a reload of a nested
 * address works. Mounted after every API router, it never answers the page for an API address, and a missing file is a
 * 404. `index.html` is never cached; the hashed files under `assets/` are cached for a year.
 */
export function createWebApp(webDir: string): express.Router {
  const router = express.Router();
  const root = resolve(webDir);

  // /api is already closed by the caller; these three prefixes answer the JSON 404 for an unknown address under them.
  router.use(API_PREFIXES, apiNotFound);

  const guard: RequestHandler = (request, response, next) => {
    if (safePath(request.path) === undefined) {
      response.status(404).type('text/plain').send('Not found');
      return;
    }
    next();
  };

  router.use(guard);
  router.use(
    express.static(webDir, {
      index: false,
      dotfiles: 'ignore',
      redirect: false,
      fallthrough: true,
      setHeaders(response, path) {
        const inside = relative(root, path).split(sep);
        if (inside.length === 1 && inside[0] === 'index.html') noStore(response);
        else if (inside[0] === 'assets') response.setHeader('Cache-Control', `public, max-age=${ONE_YEAR_SECONDS}, immutable`);
      },
    }),
  );

  router.use((request, response, next) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      next(new NotFoundError('Route not found'));
      return;
    }
    // A file that was asked for by name and is not there is a 404, never the page: a script that answers HTML breaks silently.
    if (basename(request.path).includes('.') || request.path.startsWith('/assets/')) {
      response.status(404).type('text/plain').send('Not found');
      return;
    }
    noStore(response);
    response.sendFile('index.html', { root }, (error) => {
      if (error) next(error);
    });
  });

  return router;
}

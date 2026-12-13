import { existsSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { FRONTEND_DIST_DIR } from './paths.js';

/** Club mode is the installed program: `NODE_ENV=production`. Without it nothing changes for development or tests. */
export function isClubMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === 'production';
}

/** The session cookie is `Secure` only for an installation behind HTTPS: over plain HTTP on the club network a Secure cookie would never sign anyone in. */
export function cookieSecure(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.COOKIE_SECURE?.trim().toLowerCase() === 'true';
}

/**
 * The origin allowed to send credentialed requests. Development defaults to the Vite server; club mode allows no
 * cross-origin access (`false`) unless FRONTEND_ORIGIN names one.
 */
export function corsOrigin(env: NodeJS.ProcessEnv = process.env): string | false {
  const configured = env.FRONTEND_ORIGIN?.trim();
  if (configured) return configured;
  return isClubMode(env) ? false : 'http://localhost:5173';
}

/**
 * The folder with the built screens, only in club mode (WEB_DIR overrides the default `frontend/dist`). A folder without
 * `index.html` is a missing build: it throws one line that says which command creates it, so the server never starts without screens.
 */
export function requireWebFolder(
  env: NodeJS.ProcessEnv = process.env,
  folder: string = webFolderPath(env),
): string | undefined {
  if (!isClubMode(env)) return undefined;
  if (!existsSync(join(folder, 'index.html'))) {
    throw new Error(`The screens are not built: ${folder} has no index.html. Run "pnpm build" in the project folder, then start the server again.`);
  }
  return folder;
}

function webFolderPath(env: NodeJS.ProcessEnv): string {
  const configured = env.WEB_DIR?.trim();
  if (!configured) return FRONTEND_DIST_DIR;
  return isAbsolute(configured) ? configured : resolve(process.cwd(), configured);
}

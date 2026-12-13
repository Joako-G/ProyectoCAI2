import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type AppDependencies } from '../../src/app.js';
import type { SessionStore } from '../../src/modules/auth/auth.session.js';
import { hashPassword } from '../../src/modules/users/password.js';
import type { UserRepository } from '../../src/modules/users/user.repository.js';
import type { DemoUser } from '../../src/modules/users/user.types.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';

// The club-mode server needs no database here: the accounts and the sessions are in memory.
const PAGE = '<!doctype html><html><body>THE SCREENS</body></html>';
const SECRET = 'TOP SECRET OUTSIDE THE WEB FOLDER';
const PASSWORD = 'Club-Password-1';

const account: DemoUser = { id: 'u1', name: 'Ana Gomez', email: 'ana@club.test', passwordHash: hashPassword(PASSWORD), role: 'head_secretary', active: true };
const users: UserRepository = {
  list: async () => [account],
  findById: async (id) => (id === account.id ? account : undefined),
  findByEmail: async (email) => (email.toLowerCase() === account.email ? account : undefined),
  insert: async () => ({ ok: true }),
  update: async () => ({ ok: false, failure: 'not-found' }),
  setDisciplineTeachers: async () => undefined,
};
function memorySessions(): SessionStore {
  const tokens = new Map<string, string>();
  return {
    create: async (userId) => {
      const token = tokens.size.toString(16).padStart(64, 'a');
      tokens.set(token, userId);
      return token;
    },
    resolve: async (token) => (tokens.has(token) ? { sessionId: token, user: { id: account.id, name: account.name, email: account.email, role: account.role } } : null),
    destroy: async (token) => void tokens.delete(token),
    revokeForUser: async () => undefined,
  };
}

let root: string;
let webDir: string;
const servers: Server[] = [];

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'club-mode-'));
  webDir = join(root, 'web folder');
  await mkdir(join(webDir, 'assets'), { recursive: true });
  await mkdir(join(webDir, 'brand'), { recursive: true });
  await writeFile(join(webDir, 'index.html'), PAGE);
  await writeFile(join(webDir, 'assets', 'app-abc123.js'), 'console.log("app");');
  await writeFile(join(webDir, 'brand', 'logo.txt'), 'the crest');
  await writeFile(join(webDir, '.hidden'), 'hidden');
  await writeFile(join(root, 'secret.txt'), SECRET);
});

afterAll(async () => {
  await Promise.all(servers.map((server) => new Promise<void>((done) => server.close(() => done()))));
  await rm(root, { recursive: true, force: true });
});

async function start(options: Partial<AppDependencies> = {}): Promise<{ url: string; port: number }> {
  const server = await listenOnFetchSafePort(createApp({ userRepository: users, sessions: memorySessions(), ...options }));
  servers.push(server);
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, port };
}

/** A request with the path exactly as written: `fetch` would tidy `..` away before sending it. */
function raw(port: number, path: string, method = 'GET'): Promise<{ status: number; body: string }> {
  return new Promise((done, fail) => {
    const call = request({ host: '127.0.0.1', port, path, method }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => (body += chunk));
      response.on('end', () => done({ status: response.statusCode ?? 0, body }));
    });
    call.on('error', fail);
    call.end();
  });
}

const login = (url: string) =>
  fetch(`${url}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: account.email, password: PASSWORD }) });

describe('club mode: serving the built screens', () => {
  let url: string;
  let port: number;
  beforeAll(async () => {
    ({ url, port } = await start({ webDir, frontendOrigin: false }));
  });

  it('answers the page at the root and for a reload of a nested page address', async () => {
    for (const path of ['/', '/socios', '/socios/42/editar', '/pagos/nuevo/']) {
      const response = await fetch(`${url}${path}`);
      expect(response.status, path).toBe(200);
      expect(response.headers.get('content-type')).toMatch(/text\/html/);
      expect(await response.text()).toBe(PAGE);
    }
  });

  it('serves a real file as it is, with a long cache for the hashed files under assets', async () => {
    const asset = await fetch(`${url}/assets/app-abc123.js`);
    expect(asset.status).toBe(200);
    expect(asset.headers.get('content-type')).toMatch(/javascript/);
    expect(await asset.text()).toBe('console.log("app");');
    expect(asset.headers.get('cache-control')).toMatch(/max-age=31536000/);
    expect(asset.headers.get('cache-control')).toMatch(/immutable/);
    expect(await (await fetch(`${url}/brand/logo.txt`)).text()).toBe('the crest');
  });

  it('never caches index.html, however it is asked for', async () => {
    for (const path of ['/', '/socios', '/index.html']) {
      expect((await fetch(`${url}${path}`)).headers.get('cache-control'), path).toMatch(/no-store/);
    }
    expect((await fetch(`${url}/brand/logo.txt`)).headers.get('cache-control')).not.toMatch(/immutable/);
  });

  it('answers 404, not the page, for a file that does not exist or is hidden', async () => {
    for (const path of ['/assets/missing-1.js', '/favicon.ico', '/assets/nothing', '/.hidden', '/.env', '/brand/nope.png']) {
      const response = await fetch(`${url}${path}`);
      expect(response.status, path).toBe(404);
      expect(await response.text(), path).not.toContain('THE SCREENS');
    }
  });

  it('keeps /api, /auth, /users and /health out of the page', async () => {
    const unknownApi = await fetch(`${url}/api/unknown`);
    expect(unknownApi.status).toBe(404);
    expect(await unknownApi.json()).toEqual({ error: 'not_found', message: 'Route not found' });
    expect((await fetch(`${url}/api/members/12`)).status).toBe(404);

    const me = await fetch(`${url}/auth/me`);
    expect(me.status).toBe(401);
    expect(await me.json()).toEqual({ error: 'Authentication required' });
    const list = await fetch(`${url}/users`);
    expect(list.status).toBe(401);
    expect(list.headers.get('content-type')).toMatch(/json/);
    expect(await (await fetch(`${url}/health`)).json()).toEqual({ status: 'ok' });

    for (const path of ['/auth/unknown', '/health/deep', '/api']) {
      const response = await fetch(`${url}${path}`);
      expect(response.status, path).toBe(404);
      expect(response.headers.get('content-type'), path).toMatch(/json/);
    }
  });

  it('refuses a path that climbs out of the web folder, however it is written', async () => {
    for (const path of ['/../secret.txt', '/%2e%2e/secret.txt', '/assets/..%2f..%2fsecret.txt', '/..%5csecret.txt', '/assets/../../secret.txt', '/%00', '/%zz']) {
      const response = await raw(port, path);
      expect(response.status, path).toBe(404);
      expect(response.body, path).not.toContain(SECRET);
      expect(response.body, path).not.toContain('THE SCREENS');
    }
  });

  it('answers HEAD like GET without a body', async () => {
    const page = await fetch(`${url}/socios`, { method: 'HEAD' });
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toMatch(/text\/html/);
    expect(page.headers.get('cache-control')).toMatch(/no-store/);
    expect(await page.text()).toBe('');
    const asset = await fetch(`${url}/assets/app-abc123.js`, { method: 'HEAD' });
    expect(asset.status).toBe(200);
    expect(asset.headers.get('content-length')).toBe(String('console.log("app");'.length));
    expect((await fetch(`${url}/assets/missing.js`, { method: 'HEAD' })).status).toBe(404);
  });

  it('does not answer the page to a write on a page address', async () => {
    const response = await fetch(`${url}/socios`, { method: 'POST' });
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toMatch(/json/);
  });

  it('allows no cross-origin access: no CORS header, even for a foreign origin', async () => {
    for (const path of ['/auth/me', '/health', '/socios']) {
      const response = await fetch(`${url}${path}`, { headers: { origin: 'http://localhost:5173' } });
      expect(response.headers.get('access-control-allow-origin'), path).toBeNull();
      expect(response.headers.get('access-control-allow-credentials'), path).toBeNull();
    }
  });
});

describe('club mode: opening the cross-origin door on purpose', () => {
  it('allows only the origin that FRONTEND_ORIGIN names', async () => {
    const { url } = await start({ webDir, frontendOrigin: 'https://club.example' });
    const allowed = await fetch(`${url}/auth/me`, { headers: { origin: 'https://club.example' } });
    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://club.example');
    const other = await fetch(`${url}/auth/me`, { headers: { origin: 'http://evil.example' } });
    expect(other.headers.get('access-control-allow-origin')).not.toBe('http://evil.example');
  });
});

describe('the session cookie', () => {
  it('is Secure only when asked to be, so it still signs in over the club network on plain HTTP', async () => {
    const plain = await start({ webDir, frontendOrigin: false, cookieSecure: false });
    const cookie = (await login(plain.url)).headers.get('set-cookie')!;
    expect(cookie).toMatch(/^club_session=[\da-f]{64};/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).not.toMatch(/Secure/i);

    const behindHttps = await start({ webDir, frontendOrigin: false, cookieSecure: true });
    const secure = (await login(behindHttps.url)).headers.get('set-cookie')!;
    expect(secure).toMatch(/; Secure/i);
    expect(secure).toMatch(/HttpOnly/i);
    expect(secure).toMatch(/SameSite=Lax/i);
  });

  it('keeps the same flags when it is cleared on logout', async () => {
    const secure = await start({ cookieSecure: true });
    const cleared = (await fetch(`${secure.url}/auth/logout`, { method: 'POST' })).headers.get('set-cookie')!;
    expect(cleared).toMatch(/^club_session=;/);
    expect(cleared).toMatch(/; Secure/i);
    const plain = await start();
    expect((await fetch(`${plain.url}/auth/logout`, { method: 'POST' })).headers.get('set-cookie')).not.toMatch(/Secure/i);
  });

  it('signs in and reads the session through the served app', async () => {
    const { url } = await start({ webDir, frontendOrigin: false });
    const cookie = (await login(url)).headers.get('set-cookie')!.split(';')[0]!;
    const me = await fetch(`${url}/auth/me`, { headers: { cookie } });
    expect(me.status).toBe(200);
    expect((await me.json()).user.email).toBe(account.email);
    expect((await fetch(`${url}/users`, { headers: { cookie } })).status).toBe(200);
  });
});

describe('development mode is unchanged', () => {
  it('serves no screens: a page address is a 404, not the page', async () => {
    const { url } = await start();
    const response = await fetch(`${url}/socios`);
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain('THE SCREENS');
    expect(await (await fetch(`${url}/health`)).json()).toEqual({ status: 'ok' });
  });

  it('still allows the Vite dev server origin by default', async () => {
    const { url } = await start();
    const response = await fetch(`${url}/auth/me`, { headers: { origin: 'http://localhost:5173' } });
    expect(response.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    expect(response.headers.get('access-control-allow-credentials')).toBe('true');
  });

  it('keeps the cookie without Secure by default', async () => {
    const { url } = await start();
    expect((await login(url)).headers.get('set-cookie')).not.toMatch(/Secure/i);
  });
});

describe('the server in club mode without the built screens', () => {
  it('refuses to start, with one line that says which command builds them', () => {
    const result = spawnSync(process.execPath, [resolve(__dirname, '../../dist/server.js')], {
      // No .env is loaded (the server reads process.env only), and the web folder is one that has no build.
      env: { PATH: process.env.PATH ?? '', NODE_ENV: 'production', WEB_DIR: join(root, 'no-build-here'), DATABASE_URL: 'postgres://nobody@127.0.0.1:1/none' },
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/pnpm build/);
    expect(result.stderr.trim().split('\n')).toHaveLength(1);
  });
});

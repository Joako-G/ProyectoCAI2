import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cookieSecure, corsOrigin, isClubMode, requireWebFolder } from '../../src/config/club-mode.js';
import { FRONTEND_DIST_DIR } from '../../src/config/paths.js';

describe('isClubMode', () => {
  it('is on only when NODE_ENV is production', () => {
    expect(isClubMode({ NODE_ENV: 'production' })).toBe(true);
    for (const NODE_ENV of ['development', 'test', '', undefined]) expect(isClubMode({ NODE_ENV })).toBe(false);
  });
});

describe('cookieSecure', () => {
  it('is on only when COOKIE_SECURE is true, whatever the mode', () => {
    expect(cookieSecure({ COOKIE_SECURE: 'true' })).toBe(true);
    expect(cookieSecure({ COOKIE_SECURE: ' TRUE ' })).toBe(true);
    for (const COOKIE_SECURE of ['false', '1', 'yes', '', undefined]) expect(cookieSecure({ COOKIE_SECURE, NODE_ENV: 'production' })).toBe(false);
  });
});

describe('corsOrigin', () => {
  it('keeps the development default and the FRONTEND_ORIGIN override outside club mode', () => {
    expect(corsOrigin({})).toBe('http://localhost:5173');
    expect(corsOrigin({ FRONTEND_ORIGIN: 'http://localhost:4000' })).toBe('http://localhost:4000');
  });

  it('allows no cross-origin access in club mode unless FRONTEND_ORIGIN is set', () => {
    expect(corsOrigin({ NODE_ENV: 'production' })).toBe(false);
    expect(corsOrigin({ NODE_ENV: 'production', FRONTEND_ORIGIN: '  ' })).toBe(false);
    expect(corsOrigin({ NODE_ENV: 'production', FRONTEND_ORIGIN: 'https://club.example' })).toBe('https://club.example');
  });
});

describe('requireWebFolder', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'club-web-'));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('is undefined outside club mode, so nothing is served or checked', () => {
    expect(requireWebFolder({}, join(dir, 'missing'))).toBeUndefined();
  });

  it('is the built folder in club mode, which defaults to frontend/dist', async () => {
    await writeFile(join(dir, 'index.html'), '<html></html>');
    expect(requireWebFolder({ NODE_ENV: 'production', WEB_DIR: dir })).toBe(dir);
    expect(requireWebFolder({ NODE_ENV: 'production' }, dir)).toBe(dir);
    expect(FRONTEND_DIST_DIR.replaceAll('\\', '/')).toMatch(/\/frontend\/dist$/);
  });

  it('refuses a folder without index.html with one line that names the command that builds it', () => {
    expect(() => requireWebFolder({ NODE_ENV: 'production' }, dir)).toThrow(/not built.*pnpm build/s);
    expect(() => requireWebFolder({ NODE_ENV: 'production' }, join(dir, 'missing'))).toThrow(/pnpm build/);
  });

  it('puts the problem on one line', () => {
    expect(() => requireWebFolder({ NODE_ENV: 'production' }, dir)).toThrow(/^[^\n]+$/);
  });
});

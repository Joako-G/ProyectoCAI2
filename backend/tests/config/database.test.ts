import { describe, expect, it } from 'vitest';
import { databaseUrl, requireDatabaseUrl } from '../../src/config/database.js';

describe('databaseUrl', () => {
  it('is undefined when DATABASE_URL is not set', () => {
    expect(databaseUrl({})).toBeUndefined();
  });

  it('is undefined when DATABASE_URL is blank', () => {
    expect(databaseUrl({ DATABASE_URL: '   ' })).toBeUndefined();
  });

  it('returns the trimmed value', () => {
    expect(databaseUrl({ DATABASE_URL: ' postgres://u:p@localhost:5432/db ' })).toBe('postgres://u:p@localhost:5432/db');
  });
});

describe('requireDatabaseUrl', () => {
  it('returns the trimmed value when it is set', () => {
    expect(requireDatabaseUrl({ DATABASE_URL: ' postgres://u:p@localhost:5432/db ' })).toBe('postgres://u:p@localhost:5432/db');
  });

  it('throws one clear line that names the variable and docs/database.md when it is missing or blank', () => {
    for (const env of [{}, { DATABASE_URL: '  ' }]) {
      expect(() => requireDatabaseUrl(env)).toThrow(/DATABASE_URL is not set.*docs\/database\.md/);
      try {
        requireDatabaseUrl(env);
      } catch (error) {
        expect((error as Error).message).not.toContain('\n');
      }
    }
  });
});

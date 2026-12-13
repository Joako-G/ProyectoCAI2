import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { backupDirectory } from '../../src/config/paths.js';
import { backupSources } from '../../src/modules/backup/backup.sources.js';

describe('backupDirectory', () => {
  it('defaults to backend/backups and says so', () => {
    expect(backupDirectory({})).toEqual({ path: resolve(__dirname, '../../backups'), isDefault: true });
  });

  it('passes an absolute BACKUP_DIR through, for example an external drive, and is not the default', () => {
    const absolute = resolve('/mnt/external-drive/club-backups');
    expect(backupDirectory({ BACKUP_DIR: absolute })).toEqual({ path: absolute, isDefault: false });
  });

  it('resolves a relative BACKUP_DIR against the cwd', () => {
    expect(backupDirectory({ BACKUP_DIR: 'tmp/copies' }).path).toBe(resolve(process.cwd(), 'tmp/copies'));
  });
});

describe('backupSources', () => {
  it('no longer copies the payments, trial classes, rentals, standings or cash counts files: they live in the PostgreSQL dump', () => {
    const names = backupSources().map(({ name }) => name);
    expect(names).not.toContain('users.json');
    expect(names).not.toContain('payments.json');
    expect(names).not.toContain('trial-classes.json');
    expect(names).not.toContain('rentals.json');
    expect(names).not.toContain('members.json');
    expect(names).not.toContain('memberships.json');
    expect(names).not.toContain('disciplines.json');
    expect(names).not.toContain('standings.json');
    expect(names).not.toContain('cashcounts.json');
    expect(names).not.toContain('expenses.json');
    expect(names).not.toContain('audit.json');
  });

  it('names the two seed files and nothing else: the user accounts are in the PostgreSQL dump', () => {
    expect(backupSources().map(({ name }) => name).sort()).toEqual(['disciplines.seed.json', 'members.seed.json']);
  });
});

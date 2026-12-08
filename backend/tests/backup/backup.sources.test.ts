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
  const usersFile = resolve('/srv/club/users.json');

  it('no longer copies the payments, trial classes, rentals, standings or cash counts files: they live in the PostgreSQL dump', () => {
    const names = backupSources({}, usersFile).map(({ name }) => name);
    expect(names).not.toContain('payments.json');
    expect(names).not.toContain('trial-classes.json');
    expect(names).not.toContain('rentals.json');
    expect(names).not.toContain('members.json');
    expect(names).not.toContain('memberships.json');
    expect(names).not.toContain('disciplines.json');
    expect(names).not.toContain('standings.json');
    expect(names).not.toContain('cashcounts.json');
    expect(names).not.toContain('expenses.json');
  });

  it('names every data file, the users file and the two seed files, and nothing else', () => {
    const sources = backupSources({}, usersFile);
    expect(sources.map(({ name }) => name).sort()).toEqual([
      'audit.json', 'disciplines.seed.json', 'members.seed.json',
      'users.json',
    ]);
    expect(sources.find(({ name }) => name === 'users.json')?.path).toBe(usersFile);
  });

  it('follows the file locations the operator configured', () => {
    const sources = backupSources({ AUDIT_FILE: resolve('/srv/club/auditoria.json') }, usersFile);
    expect(sources.find(({ name }) => name === 'audit.json')?.path).toBe(resolve('/srv/club/auditoria.json'));
  });
});

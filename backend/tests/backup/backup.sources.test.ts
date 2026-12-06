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

  it('no longer copies the payments file: payments live in the PostgreSQL dump', () => {
    expect(backupSources({}, usersFile).map(({ name }) => name)).not.toContain('payments.json');
  });

  it('names every data file, the users file and the two seed files, and nothing else', () => {
    const sources = backupSources({}, usersFile);
    expect(sources.map(({ name }) => name).sort()).toEqual([
      'audit.json', 'cashcounts.json', 'disciplines.json', 'disciplines.seed.json', 'expenses.json', 'members.json', 'members.seed.json',
      'memberships.json', 'rentals.json', 'standings.json', 'trial-classes.json', 'users.json',
    ]);
    expect(sources.find(({ name }) => name === 'users.json')?.path).toBe(usersFile);
    expect(sources.find(({ name }) => name === 'members.json')?.path).toBe(resolve(__dirname, '../../data/members.json'));
  });

  it('copies the standings file, wherever the operator keeps it', () => {
    const file = resolve('/srv/club/morosos.json');
    expect(backupSources({}, usersFile).find(({ name }) => name === 'standings.json')?.path).toBe(resolve(__dirname, '../../data/standings.json'));
    expect(backupSources({ STANDINGS_FILE: file }, usersFile).find(({ name }) => name === 'standings.json')?.path).toBe(file);
  });

  it('copies the trial classes file, wherever the operator keeps it', () => {
    const file = resolve('/srv/club/pruebas.json');
    expect(backupSources({}, usersFile).find(({ name }) => name === 'trial-classes.json')?.path).toBe(resolve(__dirname, '../../data/trial-classes.json'));
    expect(backupSources({ TRIAL_CLASSES_FILE: file }, usersFile).find(({ name }) => name === 'trial-classes.json')?.path).toBe(file);
  });

  it('copies the rentals file, wherever the operator keeps it', () => {
    const file = resolve('/srv/club/alquileres.json');
    expect(backupSources({}, usersFile).find(({ name }) => name === 'rentals.json')?.path).toBe(resolve(__dirname, '../../data/rentals.json'));
    expect(backupSources({ RENTALS_FILE: file }, usersFile).find(({ name }) => name === 'rentals.json')?.path).toBe(file);
  });

  it('follows the file locations the operator configured', () => {
    const sources = backupSources({ AUDIT_FILE: resolve('/srv/club/auditoria.json') }, usersFile);
    expect(sources.find(({ name }) => name === 'audit.json')?.path).toBe(resolve('/srv/club/auditoria.json'));
  });
});

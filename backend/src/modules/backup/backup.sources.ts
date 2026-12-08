import {
  DISCIPLINES_SEED_FILE,
  SEED_FILE,
} from '../../config/paths.js';
import { defaultUsersFilePath } from '../users/user.repository.js';
import type { BackupSource } from './backup.types.js';

/**
 * The files the backup copies: an explicit list of the users file and the two seed files (every other store lives
 * in PostgreSQL and is in the dump), never the whole data folder. A listing would also copy stray files such as `users.old.json`, which
 * holds old accounts and password hashes that nobody asked to keep. A new data file must be added here.
 */
export function backupSources(usersFile: string = defaultUsersFilePath): BackupSource[] {
  return [
    { name: 'users.json', path: usersFile },
    { name: 'members.seed.json', path: SEED_FILE },
    { name: 'disciplines.seed.json', path: DISCIPLINES_SEED_FILE },
  ];
}

import { readFile } from 'node:fs/promises';
import { databaseUrl } from '../config/database.js';
import { DISCIPLINES_SEED_FILE, SEED_FILE, disciplinesFilePath } from '../config/paths.js';
import { runMigrations } from '../database/migrate.js';
import { createPool } from '../database/pool.js';
import type { DisciplineSeedEntry } from '../modules/disciplines/discipline.seed.js';
import { createJsonDisciplineRepository } from '../modules/disciplines/json-discipline.repository.js';
import type { SeedEntry } from '../modules/members/member.seed.js';
import { createPgMemberRepository } from '../modules/members/pg-member.repository.js';
import { runSeed } from './run-seed.js';

async function main() {
  const url = databaseUrl();
  if (!url) throw new Error('DATABASE_URL is not set. See docs/database.md.');
  const disciplinesFile = disciplinesFilePath();
  const pool = createPool(url);
  try {
    await runMigrations(pool);
    const { disciplines, members } = await runSeed({
      disciplineRepository: createJsonDisciplineRepository(disciplinesFile),
      memberRepository: createPgMemberRepository(pool),
      disciplineEntries: JSON.parse(await readFile(DISCIPLINES_SEED_FILE, 'utf8')) as DisciplineSeedEntry[],
      memberEntries: JSON.parse(await readFile(SEED_FILE, 'utf8')) as SeedEntry[],
      force: process.argv.includes('--force'),
    });
    console.log(`Seeded ${disciplines} synthetic disciplines into ${disciplinesFile}`);
    console.log(`Seeded ${members} synthetic members into PostgreSQL`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

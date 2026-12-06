import { createPgDisciplineRepository } from '../../src/modules/disciplines/pg-discipline.repository.js';
import { createDisciplineService } from '../../src/modules/disciplines/discipline.service.js';
import type { DisciplineInput } from '../../src/modules/disciplines/discipline.types.js';
import { resetTables, sharedPool } from '../helpers/postgres.js';
import { noAudit } from '../audit/helpers.js';

export const TODAY = new Date('2026-10-21T15:00:00Z');

export const basketball: DisciplineInput = {
  name: 'Básquet',
  teachers: ['Marcos Ledesma'],
  leadTeacher: 'Marcos Ledesma',
};
export const volleyball: DisciplineInput = {
  name: 'Vóley',
  teachers: ['Carla Ibarra'],
  leadTeacher: 'Carla Ibarra',
};

/** An empty disciplines table in this test file's PostgreSQL schema, as a new temporary file used to be. */
export async function createTestContext(now: () => Date = () => TODAY) {
  const pool = await sharedPool();
  await resetTables(pool, 'disciplines');
  const repository = createPgDisciplineRepository(pool);
  const service = createDisciplineService({ audit: noAudit, repository, now });
  return { service, repository, cleanup: async () => undefined };
}

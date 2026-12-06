import { describe, expect, it } from 'vitest';
import { createPgDisciplineRepository } from '../../src/modules/disciplines/pg-discipline.repository.js';
import type { Discipline } from '../../src/modules/disciplines/discipline.types.js';
import { ConflictError } from '../../src/shared/errors.js';
import { usePostgres } from '../helpers/postgres.js';

function buildDiscipline(overrides: Partial<Discipline> = {}): Discipline {
  return {
    id: 'a',
    name: 'Básquet',
    teachers: ['Marcos Ledesma', 'Carla Ibarra'],
    leadTeacher: 'Carla Ibarra',
    status: 'active',
    trialClassLimit: 2,
    ...overrides,
  };
}

describe('PostgreSQL discipline repository', () => {
  const db = usePostgres();
  const repository = () => createPgDisciplineRepository(db.pool);
  const save = (disciplines: Discipline[]) => repository().mutate(() => ({ disciplines, result: null }));

  it('lists nothing when no discipline was saved', async () => {
    expect(await repository().list()).toEqual([]);
  });

  it('persists what a mutation returns, returns its result and reads it back unchanged', async () => {
    const minimal = buildDiscipline();
    const full = buildDiscipline({
      id: 'b',
      name: 'Vóley',
      status: 'inactive',
      leadTeacherId: 'user-7',
      trialClassPrice: 3000,
      trialClassLimit: 5,
      createdAt: '2026-01-01T10:00:00.000Z',
      deactivatedAt: '2026-10-01',
    });

    const result = await repository().mutate((disciplines) => ({ disciplines: [...disciplines, minimal, full], result: 'ok' }));

    expect(result).toBe('ok');
    expect(await repository().list()).toEqual([minimal, full]);
  });

  it('keeps the largest price the club accepts, which does not fit in 32 bits', async () => {
    await save([buildDiscipline({ trialClassPrice: 9_999_999_999 })]);

    expect((await repository().list())[0]!.trialClassPrice).toBe(9_999_999_999);
  });

  it('keeps a creation date saved as a bare date and the order of the teachers', async () => {
    await save([buildDiscipline({ createdAt: '2026-01-01', teachers: ['Zeta', 'Alfa'], leadTeacher: 'Alfa' })]);

    const [discipline] = await repository().list();
    expect(discipline!.createdAt).toBe('2026-01-01');
    expect(discipline!.teachers).toEqual(['Zeta', 'Alfa']);
  });

  it('drops the price, the lead teacher account and the deactivation date that a change leaves out', async () => {
    await save([buildDiscipline({ trialClassPrice: 3000, leadTeacherId: 'u', status: 'inactive', deactivatedAt: '2026-10-01' })]);

    await repository().mutate((disciplines) => {
      const { trialClassPrice: _price, leadTeacherId: _id, deactivatedAt: _on, ...rest } = disciplines[0]!;
      return { disciplines: [{ ...rest, status: 'active' as const }], result: null };
    });

    const [discipline] = await repository().list();
    expect(discipline).not.toHaveProperty('trialClassPrice');
    expect(discipline).not.toHaveProperty('leadTeacherId');
    expect(discipline).not.toHaveProperty('deactivatedAt');
  });

  it('writes nothing when the change throws', async () => {
    await save([buildDiscipline()]);

    await expect(
      repository().mutate(() => {
        throw new Error('abort');
      }),
    ).rejects.toThrow('abort');

    expect(await repository().list()).toEqual([buildDiscipline()]);
  });

  it('answers a repeated name, ignoring case and accents, with the conflict the service raises', async () => {
    await save([buildDiscipline()]);

    await expect(save([buildDiscipline(), buildDiscipline({ id: 'b', name: 'BASQUET' })])).rejects.toThrow(ConflictError);
    await expect(save([buildDiscipline(), buildDiscipline({ id: 'b', name: 'BASQUET' })])).rejects.toThrow('A discipline with this name already exists');
    expect(await repository().list()).toHaveLength(1);
  });

  describe('the table', () => {
    const insert = (teachers: string[], leadTeacher: string, extra = '') =>
      db.pool.query(
        `INSERT INTO disciplines (id, name, name_key, status, teachers, lead_teacher, trial_class_limit ${extra ? ', ' + extra.split('=')[0] : ''})
         VALUES ('x', 'Judo', 'judo', 'active', $1, $2, 2 ${extra ? ', ' + extra.split('=')[1] : ''})`,
        [teachers, leadTeacher],
      );

    it('refuses a lead teacher who is not among the teachers, and an empty list of teachers', async () => {
      await expect(insert(['A'], 'B')).rejects.toThrow();
      await expect(insert([], 'A')).rejects.toThrow();
      await expect(insert(['A'], 'A')).resolves.toBeDefined();
    });

    it('refuses a negative trial class price', async () => {
      await expect(insert(['A'], 'A', 'trial_class_price=-1')).rejects.toThrow();
    });
  });
});

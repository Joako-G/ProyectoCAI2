import { describe, expect, it } from 'vitest';
import type { Discipline } from '../../disciplines/types/discipline';
import { addedDisciplineFeeNotice } from './member-fees';

const discipline = (id: string, name: string): Discipline =>
  ({ id, name, status: 'active', teachers: [], teacherIds: [], leadTeacherId: null }) as unknown as Discipline;

const catalog = [discipline('d1', 'Básquet'), discipline('d2', 'Vóley'), discipline('d3', 'Taekwondo')];

describe('addedDisciplineFeeNotice', () => {
  it('says nothing when no discipline was added', () => {
    expect(addedDisciplineFeeNotice(['d1'], ['d1'], catalog)).toBeNull();
  });

  it('says nothing when a discipline was only removed', () => {
    expect(addedDisciplineFeeNotice(['d1', 'd2'], ['d1'], catalog)).toBeNull();
  });

  it('names the added discipline and warns the fee stays if it is removed', () => {
    const notice = addedDisciplineFeeNotice(['d1'], ['d1', 'd2'], catalog);
    expect(notice).toContain('Vóley');
    expect(notice).not.toContain('Básquet');
    expect(notice).toContain('mes completo');
    expect(notice).toContain('quitás');
  });

  it('names every added discipline, in the catalog order', () => {
    expect(addedDisciplineFeeNotice([], ['d3', 'd1'], catalog)).toContain('Básquet y Taekwondo');
  });

  it('separates three or more added disciplines with commas and a final "y"', () => {
    expect(addedDisciplineFeeNotice([], ['d1', 'd2', 'd3'], catalog)).toContain('Básquet, Vóley y Taekwondo');
  });

  it('uses the singular for one discipline and the plural for several', () => {
    expect(addedDisciplineFeeNotice([], ['d1'], catalog)).toContain('la cuota');
    expect(addedDisciplineFeeNotice([], ['d1', 'd2'], catalog)).toContain('las cuotas');
  });

  it('falls back to the id of a discipline missing from the catalog', () => {
    expect(addedDisciplineFeeNotice([], ['d9'], catalog)).toContain('d9');
  });
});

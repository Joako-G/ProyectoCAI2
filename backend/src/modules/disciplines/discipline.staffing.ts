import { ValidationError } from '../../shared/errors.js';
import { foldText } from '../../shared/text.js';
import type { UserRepository } from '../users/user.repository.js';
import type { DemoUser } from '../users/user.types.js';
import type { DisciplineService } from './discipline.service.js';
import type { Discipline, DisciplineInput, DisciplineListQuery } from './discipline.types.js';
import { validateDisciplineInput } from './discipline.validation.js';

/** A teacher account that can be put on a discipline. */
export interface TeacherOption {
  id: string;
  name: string;
}

/**
 * A discipline as the API shows it. Its teachers are the active teacher accounts that have it assigned, so the names
 * are always the accounts' current ones; `teacherIds` is empty and the stored names are shown for a discipline
 * whose teachers were typed in before teachers were accounts.
 */
export type StaffedDiscipline = Omit<Discipline, 'leadTeacherId'> & { teacherIds: string[]; leadTeacherId: string | null };

export interface DisciplineStaffingDeps {
  disciplines: DisciplineService;
  users: Pick<UserRepository, 'list' | 'setDisciplineTeachers'>;
}

const byName = (a: { name: string }, b: { name: string }) => foldText(a.name).localeCompare(foldText(b.name));

/**
 * Disciplines whose teachers are teacher accounts. Who teaches a discipline is stored once, on the accounts
 * (`disciplineIds`, the same list the users screen edits and the roster reads); the discipline itself only keeps
 * which of them is in charge. Saving a discipline here updates those accounts.
 */
export function createDisciplineStaffing({ disciplines, users }: DisciplineStaffingDeps) {
  const activeTeachers = async (): Promise<DemoUser[]> => (await users.list()).filter((user) => user.active && user.role === 'teacher').sort(byName);

  function view(discipline: Discipline, teachers: readonly DemoUser[]): StaffedDiscipline {
    const { leadTeacherId, ...rest } = discipline;
    const assigned = teachers.filter((teacher) => teacher.disciplineIds?.includes(discipline.id));
    // A discipline saved before teachers were accounts keeps its typed names only while no account teaches it;
    // once the head secretary assigns it to a teacher from Usuarios, the accounts are what the club means.
    if (leadTeacherId === undefined && assigned.length === 0) return { ...rest, teacherIds: [], leadTeacherId: null };
    // An account can lose the discipline from the users screen; the first remaining teacher is then in charge.
    const lead = assigned.find((teacher) => teacher.id === leadTeacherId) ?? assigned[0];
    return { ...rest, teachers: assigned.map(({ name }) => name), leadTeacher: lead?.name ?? '', teacherIds: assigned.map(({ id }) => id), leadTeacherId: lead?.id ?? null };
  }

  // The request names accounts; the discipline keeps their names as they are today, plus the id of the one in charge.
  async function toInput(raw: unknown): Promise<{ input: DisciplineInput; teacherIds: string[] }> {
    const body = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const errors: Record<string, string> = {};
    const candidates = new Map((await activeTeachers()).map((teacher) => [teacher.id, teacher]));
    const sent = Array.isArray(body.teacherIds) ? [...new Set(body.teacherIds)] : [];
    const chosen = sent.map((id) => (typeof id === 'string' ? candidates.get(id) : undefined));

    if (sent.length === 0) errors.teachers = 'At least one teacher is required';
    else if (chosen.some((teacher) => !teacher)) errors.teachers = 'Every teacher must be an active teacher account';

    const lead = chosen.find((teacher) => teacher && teacher.id === body.leadTeacherId);
    if (typeof body.leadTeacherId !== 'string' || body.leadTeacherId === '') errors.leadTeacher = 'Lead teacher is required';
    else if (!lead && !errors.teachers) errors.leadTeacher = 'Lead teacher must be one of the teachers';

    const teachers = chosen.filter((teacher): teacher is DemoUser => teacher !== undefined);
    // Two accounts may share a name; the stored names must differ, so a repeated one carries its email.
    const repeated = (name: string) => teachers.filter((teacher) => foldText(teacher.name) === foldText(name)).length > 1;
    const label = ({ name, email }: DemoUser) => (repeated(name) ? `${name} (${email})` : name);

    if (Object.keys(errors).length > 0 || !lead) {
      // Report a bad name together with the teacher errors, in one answer.
      try { validateDisciplineInput({ name: body.name, teachers: ['x'], leadTeacher: 'x', trialClassPrice: body.trialClassPrice, trialClassLimit: body.trialClassLimit }); } catch (error) {
        if (!(error instanceof ValidationError)) throw error;
        for (const field of ['name', 'trialClassPrice', 'trialClassLimit']) {
          if (error.fieldErrors[field]) errors[field] = error.fieldErrors[field]!;
        }
      }
      throw new ValidationError(errors);
    }
    return {
      input: validateDisciplineInput({
        name: body.name,
        teachers: teachers.map(label),
        leadTeacher: label(lead),
        leadTeacherId: lead.id,
        trialClassPrice: body.trialClassPrice,
        trialClassLimit: body.trialClassLimit,
      }),
      teacherIds: teachers.map(({ id }) => id),
    };
  }

  return {
    /** The active teacher accounts, by name: the ones a discipline can be given to. */
    teachers: async (): Promise<TeacherOption[]> => (await activeTeachers()).map(({ id, name }) => ({ id, name })),

    async list(query?: DisciplineListQuery): Promise<StaffedDiscipline[]> {
      const teachers = await activeTeachers();
      return (await disciplines.list(query)).map((discipline) => view(discipline, teachers));
    },

    async getById(id: string): Promise<StaffedDiscipline> {
      return view(await disciplines.getById(id), await activeTeachers());
    },

    async create(raw: unknown, actorId: string): Promise<StaffedDiscipline> {
      const { input, teacherIds } = await toInput(raw);
      const created = await disciplines.create(input, actorId);
      // Gives the discipline to exactly these teacher accounts and takes it from every other one.
      await users.setDisciplineTeachers(created.id, teacherIds);
      return view(created, await activeTeachers());
    },

    async update(id: string, raw: unknown, actorId: string): Promise<StaffedDiscipline> {
      // An unknown discipline is "not found" before its body is judged.
      await disciplines.getById(id);
      const { input, teacherIds } = await toInput(raw);
      const updated = await disciplines.update(id, input, actorId);
      await users.setDisciplineTeachers(id, teacherIds);
      return view(updated, await activeTeachers());
    },

    async deactivate(id: string, actorId: string): Promise<StaffedDiscipline> {
      return view(await disciplines.deactivate(id, actorId), await activeTeachers());
    },

    async reactivate(id: string, actorId: string): Promise<StaffedDiscipline> {
      return view(await disciplines.reactivate(id, actorId), await activeTeachers());
    },
  };
}

export type DisciplineStaffing = ReturnType<typeof createDisciplineStaffing>;

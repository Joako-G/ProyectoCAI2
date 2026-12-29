import { randomUUID } from 'node:crypto';
import { toIsoDate } from '../../shared/date.js';
import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors.js';
import { changedFields } from '../audit/audit.fields.js';
import type { AuditRecorder } from '../audit/audit.service.js';
import type { CampEnrollmentRepository, CampEnrollmentTransaction } from './camp-enrollment.repository.js';
import type { CampEnrollment, CampEnrollmentInput, CampEnrollmentQuery } from './camp-enrollment.types.js';
import { campEndDate, minimumAgeError, parseEnrollment, parseEnrollmentQuery, parseNewEnrollment, weekdayError } from './camp-enrollment.validation.js';
import type { CampSeason } from './camp-season.types.js';

/** What the module reads from the season and the members; their services satisfy these ports. */
export interface CampEnrollmentServiceDeps {
  repository: CampEnrollmentRepository;
  seasons: { get(): Promise<CampSeason> };
  members: { list(): Promise<ReadonlyArray<{ id: string; dni: string }>> };
  audit: AuditRecorder;
  now?: () => Date;
}

export function createCampEnrollmentService({ repository, seasons, members, audit, now = () => new Date() }: CampEnrollmentServiceDeps) {
  const memberIdOf = async (dni: string) => (await members.list()).find((member) => member.dni === dni)?.id;

  /** The end date and the price's name of a new or changed period, which must be within the season. */
  async function periodInSeason({ startsOn, endsOn, modality }: CampEnrollmentInput): Promise<Pick<CampEnrollment, 'endsOn' | 'modalityName'>> {
    const season = await seasons.get();
    const rate = season.rates.find(({ id }) => id === modality);
    if (!rate) throw new ValidationError({ modality: 'Must be one of the prices of the season' });
    if (startsOn < season.startDate || startsOn > season.endDate) {
      throw new ValidationError({ startsOn: `Must be within the camp season, ${season.startDate} to ${season.endDate}` });
    }
    if (rate.unit !== 'daily') return { endsOn: campEndDate(startsOn, rate, season.endDate), modalityName: rate.name };
    if (endsOn === undefined || endsOn < startsOn || endsOn > season.endDate) {
      throw new ValidationError({ endsOn: `Must be from the start date to the end of the season, ${season.endDate}` });
    }
    assertWeekday('endsOn', endsOn);
    return { endsOn, modalityName: rate.name };
  }

  function assertWeekday(field: 'startsOn' | 'endsOn', date: string): void {
    const error = weekdayError(date);
    if (error) throw new ValidationError({ [field]: error });
  }

  // Both ends are inclusive. No child attends twice on a day, whatever the turno.
  async function assertNoOverlap(tx: CampEnrollmentTransaction, enrollment: CampEnrollment): Promise<void> {
    const overlapping = (await tx.listByDni(enrollment.dni)).some(
      (other) => other.id !== enrollment.id && other.startsOn <= enrollment.endsOn && enrollment.startsOn <= other.endsOn,
    );
    if (overlapping) throw new ConflictError('This DNI is already enrolled in an overlapping period');
  }

  return {
    /** Ordered by last and first name. */
    async list(query: CampEnrollmentQuery | Record<string, unknown> = {}): Promise<CampEnrollment[]> {
      const { turno, modality, date, from, to, dni } = parseEnrollmentQuery(query);
      return (await repository.list())
        .filter(
          (row) =>
            (turno === undefined || row.turno === turno) &&
            (modality === undefined || row.modality === modality) &&
            (date === undefined || (row.startsOn <= date && date <= row.endsOn)) &&
            (from === undefined || row.endsOn >= from) &&
            (to === undefined || row.startsOn <= to) &&
            (dni === undefined || row.dni.includes(dni)),
        )
        .sort((a, b) => a.lastName.localeCompare(b.lastName, 'es') || a.firstName.localeCompare(b.firstName, 'es') || a.startsOn.localeCompare(b.startsOn));
    },

    async getById(id: string): Promise<CampEnrollment> {
      const found = await repository.find(id);
      if (!found) throw new NotFoundError('Camp enrollment not found');
      return found;
    },

    async create(raw: unknown, actorId: string): Promise<CampEnrollment> {
      const instant = now();
      const { consent, ...input } = parseNewEnrollment(raw, toIsoDate(instant));
      const period = await periodInSeason(input);
      assertWeekday('startsOn', input.startsOn);
      const memberId = await memberIdOf(input.dni);
      const enrollment: CampEnrollment = {
        id: randomUUID(),
        ...input,
        ...period,
        ...(memberId !== undefined && { memberId }),
        consent: { ...consent, recordedBy: actorId, recordedAt: instant.toISOString() },
        createdBy: actorId,
        createdAt: instant.toISOString(),
      };
      await repository.inTransaction(async (tx) => {
        await tx.lockDni(enrollment.dni);
        await assertNoOverlap(tx, enrollment);
        await tx.insert(enrollment);
      });
      await audit.record({ actorId, action: 'create', entityType: 'camp_enrollment', entityId: enrollment.id });
      return enrollment;
    },

    /** Replaces the data and the pick-up list. The consent stays; the member link follows a corrected DNI. */
    async update(id: string, raw: unknown, actorId: string): Promise<CampEnrollment> {
      const today = toIsoDate(now());
      const input = parseEnrollment(raw, today);
      const linked = await memberIdOf(input.dni);
      const { before, after } = await repository.inTransaction(async (tx) => {
        await tx.lockDni(input.dni);
        const current = await tx.lockById(id);
        if (!current) throw new NotFoundError('Camp enrollment not found');
        // A season changed afterwards must not block the correction of a phone, nor move the dates already agreed.
        const periodChanged =
          input.modality !== current.modality || input.startsOn !== current.startsOn || (input.endsOn ?? current.endsOn) !== current.endsOn;
        const period = periodChanged ? await periodInSeason(input) : { endsOn: current.endsOn, modalityName: current.modalityName };
        if (input.startsOn !== current.startsOn) assertWeekday('startsOn', input.startsOn);
        // Nor must the minimum age block the correction of a child enrolled before that rule existed.
        const tooYoung = input.birthDate === current.birthDate ? undefined : minimumAgeError(input.birthDate, today);
        if (tooYoung) throw new ValidationError({ birthDate: tooYoung });
        const memberId = input.dni === current.dni ? current.memberId : linked;
        const next: CampEnrollment = {
          id,
          ...input,
          ...period,
          ...(memberId !== undefined && { memberId }),
          consent: current.consent,
          ...(current.medicalPurgedAt !== undefined && { medicalPurgedAt: current.medicalPurgedAt }),
          createdBy: current.createdBy,
          createdAt: current.createdAt,
        };
        // The charge was made for this modality and these dates; annulling it unlocks them.
        if (periodChanged && (await tx.hasLiveCharge(id))) {
          throw new ConflictError('The modality and dates cannot change while the enrollment has a live charge; annul the charge first');
        }
        await assertNoOverlap(tx, next);
        await tx.update(next);
        return { before: current, after: next };
      });
      await audit.record({ actorId, action: 'update', entityType: 'camp_enrollment', entityId: id, changedFields: changedFields({ ...before }, { ...after }, ['modalityName']) });
      return after;
    },
  };
}

export type CampEnrollmentService = ReturnType<typeof createCampEnrollmentService>;

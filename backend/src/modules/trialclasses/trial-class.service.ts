import { randomUUID } from 'node:crypto';
import { toIsoDate } from '../../shared/date.js';
import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors.js';
import { createReceiptSeries, highestReceiptNumberOf, type ReceiptSeries } from '../../shared/receipt-series.js';
import type { AuditRecorder } from '../audit/audit.service.js';
import type { TrialClassRepository } from './trial-class.repository.js';
import type { ChargeTrialClassInput, TrialClass, TrialClassDiscipline, TrialClassQuery } from './trial-class.types.js';
import { parseAnnulReason, parseChargeBody, parseListQuery } from './trial-class.validation.js';

/** The slice of the disciplines the trial classes need; the staffed discipline view satisfies it. */
export interface TrialClassDisciplineLookup {
  getById(id: string): Promise<TrialClassDiscipline>;
}

export interface TrialClassServiceDeps {
  repository: TrialClassRepository;
  disciplines: TrialClassDisciplineLookup;
  audit: AuditRecorder;
  /**
   * The receipt series shared with member payments. Without it the series holds only the trial classes, which is
   * right only when nothing else issues receipts; the server always passes the one the payment service uses.
   */
  receiptSeries?: ReceiptSeries;
  now?: () => Date;
}

function sameRequest(stored: TrialClass, input: ChargeTrialClassInput): boolean {
  return (
    stored.dni === input.dni &&
    stored.firstName === input.firstName &&
    stored.lastName === input.lastName &&
    stored.disciplineId === input.disciplineId &&
    stored.method === input.method
  );
}

export function createTrialClassService({ repository, disciplines, audit, receiptSeries, now = () => new Date() }: TrialClassServiceDeps) {
  const series = receiptSeries ?? createReceiptSeries([highestReceiptNumberOf(() => repository.list())]);

  async function disciplineOf(id: string): Promise<TrialClassDiscipline> {
    try {
      return await disciplines.getById(id);
    } catch (error) {
      if (error instanceof NotFoundError) throw new ValidationError({ disciplineId: 'Unknown discipline' });
      throw error;
    }
  }

  return {
    // Newest first, annulled ones included. `dni` is matched after normalizing it.
    async list(query: TrialClassQuery = {}): Promise<TrialClass[]> {
      const { dni, disciplineId } = parseListQuery(query);
      return (await repository.list())
        .filter((record) => (dni === undefined || record.dni === dni) && (disciplineId === undefined || record.disciplineId === disciplineId))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.receiptNumber - a.receiptNumber);
    },

    async getById(id: string): Promise<TrialClass> {
      const found = (await repository.list()).find((record) => record.id === id);
      if (!found) throw new NotFoundError('Trial class not found');
      return found;
    },

    // The price, teacher and date are decided here from the discipline and the clock, never taken from the request.
    // The limit check and the write are one repository step, and the receipt number is taken while holding the series.
    async charge(raw: unknown, actorId: string): Promise<TrialClass> {
      const input = parseChargeBody(raw);
      if (typeof actorId !== 'string' || actorId.trim() === '') throw new ValidationError({ actorId: 'Required' });
      const discipline = await disciplineOf(input.disciplineId);
      let created = false as boolean;

      const stored = await series.exclusive(async () => {
        const floor = await series.highest();
        return repository.mutate((records) => {
          // A repeated request returns what it already created and writes nothing. It runs before the discipline and
          // limit checks, because a replay must still answer after the limit was reached or the discipline closed.
          const previous = records.find((record) => record.requestId === input.requestId && !record.annulment);
          if (previous) {
            if (!sameRequest(previous, input)) throw new ConflictError('Request id was already used for a different trial class');
            return { trialClasses: records, result: previous };
          }
          if (discipline.status !== 'active') throw new ConflictError('The discipline is inactive');
          if (discipline.trialClassPrice === undefined) throw new ConflictError('The discipline has no trial class price');
          const taken = records.filter((record) => record.dni === input.dni && record.disciplineId === discipline.id && !record.annulment).length;
          if (taken >= discipline.trialClassLimit) {
            throw new ConflictError(`Trial class limit reached: ${discipline.trialClassLimit} per person in this discipline`);
          }
          const instant = now();
          // Annulled records stay in the file, so the maximum never goes back and numbers are never reused.
          const receiptNumber = Math.max(floor, records.reduce((highest, record) => Math.max(highest, record.receiptNumber), 0)) + 1;
          const trialClass: TrialClass = {
            id: randomUUID(),
            receiptNumber,
            requestId: input.requestId,
            dni: input.dni,
            firstName: input.firstName,
            lastName: input.lastName,
            disciplineId: discipline.id,
            disciplineName: discipline.name,
            teacherId: discipline.leadTeacherId,
            teacherName: discipline.leadTeacher,
            amount: discipline.trialClassPrice,
            method: input.method,
            date: toIsoDate(instant),
            createdBy: actorId,
            createdAt: instant.toISOString(),
          };
          created = true;
          return { trialClasses: [...records, trialClass], result: trialClass };
        });
      });

      // A replayed request wrote nothing, so it leaves no entry either. The audit log never holds the person.
      if (created) await audit.record({ actorId, action: 'create', entityType: 'trial_class', entityId: stored.id });
      return stored;
    },

    // Who may annul is enforced by the route; this records the reason, the user and the instant.
    async annul(id: string, reason: unknown, actorId: string): Promise<TrialClass> {
      const text = parseAnnulReason(reason);
      if (typeof actorId !== 'string' || actorId.trim() === '') throw new ValidationError({ actorId: 'Required' });
      const annulled = await repository.mutate((records) => {
        const index = records.findIndex((record) => record.id === id);
        if (index === -1) throw new NotFoundError('Trial class not found');
        const current = records[index]!;
        if (current.annulment) throw new ConflictError('Trial class is already annulled');
        const result: TrialClass = { ...current, annulment: { reason: text, by: actorId, at: now().toISOString() } };
        return { trialClasses: records.map((record, position) => (position === index ? result : record)), result };
      });
      // The reason is free text and stays out of the log.
      await audit.record({ actorId, action: 'annul', entityType: 'trial_class', entityId: annulled.id });
      return annulled;
    },
  };
}

export type TrialClassService = ReturnType<typeof createTrialClassService>;

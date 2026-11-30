import { createJsonStore } from '../../database/json-store.js';
import { isRealDate } from '../expenses/expense.validation.js';
import { PAYMENT_METHODS } from '../payments/payment.types.js';
import type { TrialClassRepository } from './trial-class.repository.js';
import type { TrialClass } from './trial-class.types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isWellShaped(value: unknown): value is TrialClass {
  if (!isRecord(value)) return false;
  const textFields = ['id', 'requestId', 'firstName', 'lastName', 'disciplineId', 'disciplineName', 'teacherName', 'createdBy', 'createdAt'];
  if (!textFields.every((field) => typeof value[field] === 'string')) return false;
  if (typeof value.dni !== 'string' || !/^\d{7,8}$/.test(value.dni)) return false;
  if (value.teacherId !== null && typeof value.teacherId !== 'string') return false;
  if (!Number.isSafeInteger(value.receiptNumber) || (value.receiptNumber as number) < 1) return false;
  if (!Number.isSafeInteger(value.amount) || (value.amount as number) < 1) return false;
  if (!PAYMENT_METHODS.includes(value.method as never)) return false;
  // The list sorts and filters by comparing these as text, so a malformed date would silently misplace a row.
  if (typeof value.date !== 'string' || !isRealDate(value.date)) return false;
  if (value.annulment === undefined) return true;
  const { annulment } = value;
  return isRecord(annulment) && typeof annulment.reason === 'string' && typeof annulment.by === 'string' && typeof annulment.at === 'string';
}

export function createJsonTrialClassRepository(filePath: string): TrialClassRepository {
  const store = createJsonStore<TrialClass[]>(filePath, []);

  // A parsed-but-wrong shape must never reach a mutation: writing back would destroy the file.
  function assertTrialClasses(value: unknown): TrialClass[] {
    if (!Array.isArray(value) || !value.every(isWellShaped)) {
      throw new Error(`Invalid trial classes file ${filePath}: it must contain a JSON array of trial classes`);
    }
    return value;
  }

  return {
    list: async () => assertTrialClasses(await store.read()),
    async mutate(change) {
      let result!: ReturnType<typeof change>['result'];
      await store.update((current) => {
        const outcome = change(assertTrialClasses(current));
        result = outcome.result;
        return outcome.trialClasses;
      });
      return result;
    },
  };
}

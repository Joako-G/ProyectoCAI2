import { createJsonStore } from '../../database/json-store.js';
import type { DeregistrationRepository } from './deregistration.repository.js';
import type { DeregistrationRecord } from './deregistration.types.js';
import { PERIOD_PATTERN } from './pricing.js';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isWellShaped(value: unknown): value is DeregistrationRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (typeof record.memberId !== 'string' || record.memberId === '') return false;
  if (typeof record.deregisteredOn !== 'string' || !DATE_PATTERN.test(record.deregisteredOn)) return false;
  if (typeof record.frozenThrough !== 'string' || !PERIOD_PATTERN.test(record.frozenThrough)) return false;
  if (typeof record.recordedAt !== 'string') return false;
  const { closedOn } = record;
  return closedOn === undefined || closedOn === null || (typeof closedOn === 'string' && DATE_PATTERN.test(closedOn));
}

export function createJsonDeregistrationRepository(filePath: string): DeregistrationRepository {
  const store = createJsonStore<DeregistrationRecord[]>(filePath, []);

  // A parsed-but-wrong shape must never reach a mutation: writing back would destroy the file.
  function assertRecords(value: unknown): DeregistrationRecord[] {
    if (!Array.isArray(value) || !value.every(isWellShaped)) {
      throw new Error(`Invalid deregistrations file ${filePath}: it must contain a JSON array of deregistration records`);
    }
    return value;
  }

  return {
    list: async () => assertRecords(await store.read()),
    async openIfAbsent(record) {
      let added = false;
      await store.update((current) => {
        const records = assertRecords(current);
        added = !records.some((entry) => entry.memberId === record.memberId && !entry.closedOn);
        return added ? [...records, record] : records;
      });
      return added;
    },
    async close(memberId, closedOn) {
      if (!DATE_PATTERN.test(closedOn)) throw new Error(`Invalid closedOn date: ${closedOn}`);
      let closed = false;
      await store.update((current) => {
        const records = assertRecords(current);
        const index = records.findIndex((entry) => entry.memberId === memberId && !entry.closedOn);
        closed = index !== -1;
        return closed ? records.map((entry, position) => (position === index ? { ...entry, closedOn } : entry)) : records;
      });
      return closed;
    },
  };
}

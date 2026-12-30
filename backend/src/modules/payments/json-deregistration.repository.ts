import { createJsonStore } from '../../database/json-store.js';
import type { DeregistrationRepository } from './deregistration.repository.js';
import type { DeregistrationRecord } from './deregistration.types.js';
import { DATE_PATTERN, assertDeregistrationRecords } from './deregistration.shape.js';

export function createJsonDeregistrationRepository(filePath: string): DeregistrationRepository {
  const store = createJsonStore<DeregistrationRecord[]>(filePath, []);

  const assertRecords = (value: unknown) => assertDeregistrationRecords(value, `file ${filePath}`);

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
    async discardOpen(memberId) {
      let discarded = false;
      await store.update((current) => {
        const records = assertRecords(current);
        const kept = records.filter((entry) => entry.memberId !== memberId || entry.closedOn);
        discarded = kept.length < records.length;
        return kept;
      });
      return discarded;
    },
    async waive(record, waiver) {
      let stored = false;
      await store.update((current) => {
        const records = assertRecords(current);
        const index = records.findIndex((entry) => entry.memberId === record.memberId && !entry.closedOn);
        stored = index === -1 || !records[index]!.waiver;
        if (!stored) return records;
        if (index === -1) return [...records, { ...record, waiver: { ...waiver, openedRecord: true } }];
        return records.map((entry, position) => (position === index ? { ...entry, waiver: { ...waiver, openedRecord: false } } : entry));
      });
      return stored;
    },
    async undoWaiver(memberId) {
      await store.update((current) =>
        assertRecords(current).flatMap((entry) => {
          if (entry.memberId !== memberId || entry.closedOn || !entry.waiver) return [entry];
          const { waiver, ...record } = entry;
          return waiver.openedRecord ? [] : [{ ...record, keptActive: true as const }];
        }),
      );
    },
  };
}

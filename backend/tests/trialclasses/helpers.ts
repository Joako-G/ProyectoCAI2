import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NotFoundError } from '../../src/shared/errors.js';
import { createReceiptSeries, highestReceiptNumberOf } from '../../src/shared/receipt-series.js';
import type { AuditRecorder } from '../../src/modules/audit/audit.service.js';
import { createJsonTrialClassRepository } from '../../src/modules/trialclasses/json-trial-class.repository.js';
import { createTrialClassService } from '../../src/modules/trialclasses/trial-class.service.js';
import type { TrialClassDiscipline } from '../../src/modules/trialclasses/trial-class.types.js';
import { noAudit } from '../audit/helpers.js';
import { createTestContext as createPayments } from '../payments/payment.helpers.js';

/** 2026-10-05 in the club time zone. */
export const TODAY = new Date('2026-10-05T15:00:00Z');
export const ACTOR = 'user-secretary';

export const basket: TrialClassDiscipline = {
  id: 'basket',
  name: 'Básquet',
  status: 'active',
  trialClassPrice: 3000,
  trialClassLimit: 2,
  leadTeacherId: 'teacher-marcos',
  leadTeacher: 'Marcos Ledesma',
};

export const validBody = { dni: '30123456', firstName: 'Nora', lastName: 'Díaz', disciplineId: 'basket', method: 'cash', requestId: 'request-0001' };

/** The real trial class service over temporary files, a fixed clock, and the series shared with a real payment service. */
export async function createTestContext(options: { disciplines?: TrialClassDiscipline[]; audit?: AuditRecorder; now?: () => Date } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'trial-classes-'));
  const file = join(dir, 'trial-classes.json');
  const repository = createJsonTrialClassRepository(file);
  const disciplines = options.disciplines ?? [{ ...basket }];
  const now = options.now ?? (() => TODAY);
  // Both writers share one series, as server.ts wires them; the payments are read lazily because they are built after it.
  let payments!: Awaited<ReturnType<typeof createPayments>>;
  const receiptSeries = createReceiptSeries([highestReceiptNumberOf(() => payments.repository.list()), highestReceiptNumberOf(() => repository.list())]);
  payments = await createPayments({ now, receiptSeries });
  const service = createTrialClassService({
    repository,
    disciplines: {
      getById: async (id) => {
        const found = disciplines.find((discipline) => discipline.id === id);
        if (!found) throw new NotFoundError('Discipline not found');
        return found;
      },
    },
    audit: options.audit ?? noAudit,
    receiptSeries,
    now,
  });
  return {
    service,
    repository,
    payments,
    receiptSeries,
    disciplines,
    file,
    cleanup: async () => {
      await payments.cleanup();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

export function trackContexts() {
  const cleanups: Array<() => Promise<void>> = [];
  return {
    async create(options?: Parameters<typeof createTestContext>[0]) {
      const context = await createTestContext(options);
      cleanups.push(context.cleanup);
      return context;
    },
    async cleanup() {
      while (cleanups.length > 0) await cleanups.pop()!();
    },
  };
}

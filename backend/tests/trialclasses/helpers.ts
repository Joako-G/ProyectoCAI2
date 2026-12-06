import { NotFoundError } from '../../src/shared/errors.js';
import type { AuditRecorder } from '../../src/modules/audit/audit.service.js';
import { createPgTrialClassRepository } from '../../src/modules/trialclasses/pg-trial-class.repository.js';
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

/**
 * The real trial class service over PostgreSQL (the schema of the payments test context, which it shares so both take
 * receipt numbers from the same counter, as server.ts wires them) and a fixed clock.
 */
export async function createTestContext(options: { disciplines?: TrialClassDiscipline[]; audit?: AuditRecorder; now?: () => Date } = {}) {
  const disciplines = options.disciplines ?? [{ ...basket }];
  const now = options.now ?? (() => TODAY);
  const payments = await createPayments({ now });
  const repository = createPgTrialClassRepository(payments.pool);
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
    now,
  });
  return {
    service,
    repository,
    payments,
    disciplines,
    cleanup: async () => {
      await payments.cleanup();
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

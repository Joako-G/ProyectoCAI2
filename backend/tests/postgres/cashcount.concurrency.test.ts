import { afterEach, describe, expect, it } from 'vitest';
import { ConflictError } from '../../src/shared/errors.js';
import { createTestContext } from '../cashcount/helpers.js';

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!();
});

describe('concurrent closes of the same day', () => {
  it('lets one close succeed and answers a conflict to the others', async () => {
    const context = await createTestContext();
    cleanups.push(context.cleanup);
    const results = await Promise.allSettled([1, 2, 3, 4, 5].map((n) => context.cashCount.close({ countedCash: 1000 + n }, 'user-head')));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
    expect(rejected).toHaveLength(4);
    for (const { reason } of rejected) {
      expect(reason).toBeInstanceOf(ConflictError);
      expect((reason as Error).message).toBe('The day 2026-10-05 is already closed');
    }
    expect(await context.repository.list()).toHaveLength(1);
  });
});

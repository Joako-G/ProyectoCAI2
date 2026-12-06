import { describe, expect, it, vi } from 'vitest';
import { prepareDatabase } from '../../src/database/startup.js';

const SECRET_URL = 'postgres://club:s3cret-pass@127.0.0.1:5432/club_socios';

describe('prepareDatabase', () => {
  it('runs the migrations and logs how many it applied', async () => {
    const log = vi.fn();
    const migrate = vi.fn(async () => ['004_create_receipt_counter.sql']);
    await prepareDatabase({ migrate, log, connectionString: SECRET_URL });
    expect(migrate).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('1 database migration'));
  });

  it('stays quiet when nothing was pending', async () => {
    const log = vi.fn();
    await prepareDatabase({ migrate: async () => [], log, connectionString: SECRET_URL });
    expect(log).not.toHaveBeenCalled();
  });

  it('fails loudly when the database is down: one line, no credentials', async () => {
    const migrate = async () => {
      throw Object.assign(new Error(`connect ECONNREFUSED 127.0.0.1:5432 (${SECRET_URL})`), { code: 'ECONNREFUSED' });
    };
    const error = await prepareDatabase({ migrate, log: vi.fn(), connectionString: SECRET_URL }).catch((caught: Error) => caught);
    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toContain('The server cannot start without PostgreSQL');
    expect(message).toContain('ECONNREFUSED');
    expect(message).not.toContain('s3cret-pass');
    expect(message).not.toContain('\n');
  });

  it('fails loudly when a migration itself fails and names the file', async () => {
    const migrate = async () => {
      throw new Error('Migration 004_x.sql failed: syntax error');
    };
    await expect(prepareDatabase({ migrate, log: vi.fn(), connectionString: SECRET_URL })).rejects.toThrow(/Migration 004_x\.sql failed/);
  });
});

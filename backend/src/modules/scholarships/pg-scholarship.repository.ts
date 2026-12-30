import type pg from 'pg';
import { lockTable } from '../../database/collection-changes.js';
import { withTransaction, type Queryable } from '../../database/transaction.js';
import { ConflictError } from '../../shared/errors.js';
import { foldText } from '../../shared/text.js';
import { BENEFIT_CONCEPTS, type FeeCoverage } from '../payments/fee-benefit.js';
import type { ScholarshipRepository } from './scholarship.repository.js';
import type { Scholarship, ScholarshipType } from './scholarship.types.js';

type TypeRow = Omit<ScholarshipType, 'createdAt'> & { createdAt: Date };

type GrantRow = Omit<Scholarship, 'note' | 'grantedAt' | 'annulledBy' | 'annulledAt'> & {
  note: string | null;
  grantedAt: Date;
  annulledBy: string | null;
  annulledAt: Date | null;
};

// PostgreSQL returns the keys of a JSONB in its own order. Rebuilt in ours, so an unchanged coverage compares equal.
function inOrder(coverage: FeeCoverage): FeeCoverage {
  return Object.fromEntries(BENEFIT_CONCEPTS.map((concept) => [concept, { kind: coverage[concept].kind, value: coverage[concept].value }])) as unknown as FeeCoverage;
}

const GRANT_COLUMNS = `id, member_id AS "memberId", type_id AS "typeId", name, coverage, surcharge, from_period AS "from",
  through_period AS "through", note, granted_by AS "grantedBy", granted_at AS "grantedAt",
  annulled_by AS "annulledBy", annulled_at AS "annulledAt"`;

function toGrant({ note, grantedAt, annulledBy, annulledAt, ...row }: GrantRow): Scholarship {
  return {
    ...row,
    coverage: inOrder(row.coverage),
    grantedAt: grantedAt.toISOString(),
    ...(note === null ? {} : { note }),
    ...(annulledBy === null || annulledAt === null ? {} : { annulledBy, annulledAt: annulledAt.toISOString() }),
  };
}

async function readGrants(client: Queryable, memberId?: string): Promise<Scholarship[]> {
  const { rows } = await client.query<GrantRow>(
    `SELECT ${GRANT_COLUMNS} FROM member_scholarships WHERE $1::text IS NULL OR member_id = $1 ORDER BY seq`,
    [memberId ?? null],
  );
  return rows.map(toGrant);
}

/** Scholarships live in PostgreSQL (migration 215). */
export function createPgScholarshipRepository(pool: pg.Pool): ScholarshipRepository {
  return {
    async listTypes() {
      const { rows } = await pool.query<TypeRow>(
        `SELECT id, name, coverage, duration_months AS "durationMonths", surcharge, status, created_at AS "createdAt"
           FROM scholarship_types ORDER BY seq`,
      );
      return rows.map((row) => ({ ...row, coverage: inOrder(row.coverage), createdAt: row.createdAt.toISOString() }));
    },

    async saveType(type) {
      try {
        await pool.query(
          `INSERT INTO scholarship_types (id, name, name_key, coverage, duration_months, surcharge, status, created_at)
           VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8)
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name, name_key = EXCLUDED.name_key, coverage = EXCLUDED.coverage,
             duration_months = EXCLUDED.duration_months, surcharge = EXCLUDED.surcharge, status = EXCLUDED.status`,
          [type.id, type.name, foldText(type.name), JSON.stringify(type.coverage), type.durationMonths, type.surcharge, type.status, type.createdAt],
        );
      } catch (error) {
        const { code, constraint } = error as { code?: string; constraint?: string };
        if (code === '23505' && constraint === 'scholarship_types_name_key_unique') {
          throw new ConflictError('A scholarship with this name already exists');
        }
        throw error;
      }
    },

    list: () => readGrants(pool),

    change: (memberId, change) =>
      withTransaction(pool, async (client) => {
        await lockTable(client, 'member_scholarships');
        const grant = change(await readGrants(client, memberId));
        await client.query(
          `INSERT INTO member_scholarships
             (id, member_id, type_id, name, coverage, surcharge, from_period, through_period, note, granted_by, granted_at, annulled_by, annulled_at)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11, $12, $13)
           ON CONFLICT (id) DO UPDATE SET
             through_period = EXCLUDED.through_period, annulled_by = EXCLUDED.annulled_by, annulled_at = EXCLUDED.annulled_at`,
          [
            grant.id, grant.memberId, grant.typeId, grant.name, JSON.stringify(grant.coverage), grant.surcharge, grant.from,
            grant.through, grant.note ?? null, grant.grantedBy, grant.grantedAt, grant.annulledBy ?? null, grant.annulledAt ?? null,
          ],
        );
        return grant;
      }),

    async removeForMember(memberId) {
      const result = await pool.query('DELETE FROM member_scholarships WHERE member_id = $1', [memberId]);
      return (result.rowCount ?? 0) > 0;
    },
  };
}

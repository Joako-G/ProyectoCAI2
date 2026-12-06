import type pg from 'pg';
import { receiptCounter } from '../../database/receipt-counter.js';
import { withTransaction, type Queryable } from '../../database/transaction.js';
import { ConflictError } from '../../shared/errors.js';
import { foldText } from '../../shared/text.js';
import type { PaymentMethod } from '../payments/payment.types.js';
import type { RentalRepository, RentalRowLock, RentalTransaction } from './rental.repository.js';
import type { RentalAgreement, RentalAnnulment, RentalCharge, RentalData, RentalRows, RentalSpace, RentalTenant } from './rental.types.js';

const SPACE_COLUMNS = 'id, name, active, created_at AS "createdAt"';
const TENANT_COLUMNS = 'id, name, contact, tax_id AS "taxId", active, created_at AS "createdAt"';
const AGREEMENT_COLUMNS = 'id, tenant_id AS "tenantId", space_id AS "spaceId", monthly_amount AS "monthlyAmount", active, created_at AS "createdAt"';
// Dates leave the database as text so a club date never passes through a JavaScript Date and its time zone.
const CHARGE_COLUMNS = `id, receipt_number AS "receiptNumber", request_id AS "requestId", tenant_id AS "tenantId", tenant_name AS "tenantName",
  space_id AS "spaceId", space_name AS "spaceName", agreement_id AS "agreementId", period, amount, method,
  transfer_reference AS "transferReference", transfer_date::text AS "transferDate", charge_date::text AS date,
  created_by AS "createdBy", created_at AS "createdAt", annulment`;

type Timestamped = { createdAt: Date };
const iso = ({ createdAt }: Timestamped) => createdAt.toISOString();

// Optional fields are left out (not undefined) so a row reads back exactly as the service built it.
function toSpace(row: Omit<RentalSpace, 'createdAt'> & Timestamped): RentalSpace {
  return { ...row, createdAt: iso(row) };
}

function toTenant({ contact, taxId, ...row }: Omit<RentalTenant, 'createdAt' | 'contact' | 'taxId'> & Timestamped & { contact: string | null; taxId: string | null }): RentalTenant {
  return { ...row, createdAt: iso(row), ...(contact === null ? {} : { contact }), ...(taxId === null ? {} : { taxId }) };
}

function toAgreement(row: Omit<RentalAgreement, 'createdAt'> & Timestamped): RentalAgreement {
  return { ...row, createdAt: iso(row) };
}

interface ChargeRow extends Omit<RentalCharge, 'createdAt' | 'transferReference' | 'transferDate' | 'annulment' | 'method'>, Timestamped {
  method: PaymentMethod;
  transferReference: string | null;
  transferDate: string | null;
  annulment: RentalAnnulment | null;
}

function toCharge({ transferReference, transferDate, annulment, ...row }: ChargeRow): RentalCharge {
  return {
    ...row,
    createdAt: iso(row),
    ...(transferReference === null ? {} : { transferReference }),
    ...(transferDate === null ? {} : { transferDate }),
    ...(annulment ? { annulment } : {}),
  };
}

const SPACE_NAME_CONSTRAINT = 'rental_spaces_name_key_unique';
const ACTIVE_PAIR_INDEX = 'rental_agreements_active_pair';
const REQUEST_ID_INDEX = 'rental_charges_request_id_live';
const MONTH_INDEX = 'rental_charges_month_live';

/** Turns the unique violations the service answers with a 409 into the same `ConflictError`s it always threw. */
function conflictFor(error: unknown): ConflictError | undefined {
  const { code, constraint } = error as { code?: string; constraint?: string };
  if (code !== '23505') return undefined;
  if (constraint === SPACE_NAME_CONSTRAINT) return new ConflictError('A space with this name already exists');
  if (constraint === ACTIVE_PAIR_INDEX) return new ConflictError('This tenant already has an active agreement for this space');
  if (constraint === REQUEST_ID_INDEX) return new ConflictError('Request id was already used for a different rental charge');
  if (constraint === MONTH_INDEX) return new ConflictError('This month was already charged for this tenant and space');
  return undefined;
}

async function translating<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw conflictFor(error) ?? error;
  }
}

function transactionOn(client: pg.PoolClient): RentalTransaction {
  const query = <T extends pg.QueryResultRow>(text: string, values: unknown[] = []) => client.query<T>(text, values);
  const lockClause = (lock: RentalRowLock) => (lock === 'update' ? 'FOR UPDATE' : 'FOR SHARE');

  return {
    async get(kind, id, lock) {
      const lockSql = lockClause(lock);
      if (kind === 'space') {
        const { rows } = await query<RentalSpace & Timestamped>(`SELECT ${SPACE_COLUMNS} FROM rental_spaces WHERE id = $1 ${lockSql}`, [id]);
        return (rows[0] ? toSpace(rows[0]) : undefined) as unknown as RentalRows[typeof kind] | undefined;
      }
      if (kind === 'tenant') {
        const { rows } = await query<Parameters<typeof toTenant>[0]>(`SELECT ${TENANT_COLUMNS} FROM rental_tenants WHERE id = $1 ${lockSql}`, [id]);
        return (rows[0] ? toTenant(rows[0]) : undefined) as unknown as RentalRows[typeof kind] | undefined;
      }
      const { rows } = await query<RentalAgreement & Timestamped>(`SELECT ${AGREEMENT_COLUMNS} FROM rental_agreements WHERE id = $1 ${lockSql}`, [id]);
      return (rows[0] ? toAgreement(rows[0]) : undefined) as unknown as RentalRows[typeof kind] | undefined;
    },

    insert(kind, row) {
      return translating(async () => {
        if (kind === 'space') {
          const space = row as RentalSpace;
          await query('INSERT INTO rental_spaces (id, name, name_key, active, created_at) VALUES ($1, $2, $3, $4, $5)', [space.id, space.name, foldText(space.name), space.active, space.createdAt]);
        } else if (kind === 'tenant') {
          const tenant = row as RentalTenant;
          await query('INSERT INTO rental_tenants (id, name, contact, tax_id, active, created_at) VALUES ($1, $2, $3, $4, $5, $6)', [tenant.id, tenant.name, tenant.contact ?? null, tenant.taxId ?? null, tenant.active, tenant.createdAt]);
        } else {
          const agreement = row as RentalAgreement;
          await query('INSERT INTO rental_agreements (id, tenant_id, space_id, monthly_amount, active, created_at) VALUES ($1, $2, $3, $4, $5, $6)', [agreement.id, agreement.tenantId, agreement.spaceId, agreement.monthlyAmount, agreement.active, agreement.createdAt]);
        }
      });
    },

    update(kind, row) {
      return translating(async () => {
        if (kind === 'space') {
          const space = row as RentalSpace;
          await query('UPDATE rental_spaces SET name = $2, name_key = $3, active = $4 WHERE id = $1', [space.id, space.name, foldText(space.name), space.active]);
        } else if (kind === 'tenant') {
          const tenant = row as RentalTenant;
          await query('UPDATE rental_tenants SET name = $2, contact = $3, tax_id = $4, active = $5 WHERE id = $1', [tenant.id, tenant.name, tenant.contact ?? null, tenant.taxId ?? null, tenant.active]);
        } else {
          const agreement = row as RentalAgreement;
          await query('UPDATE rental_agreements SET monthly_amount = $2, active = $3 WHERE id = $1', [agreement.id, agreement.monthlyAmount, agreement.active]);
        }
      });
    },

    async findActiveAgreement(tenantId, spaceId) {
      const { rows } = await query<RentalAgreement & Timestamped>(`SELECT ${AGREEMENT_COLUMNS} FROM rental_agreements WHERE tenant_id = $1 AND space_id = $2 AND active FOR SHARE`, [tenantId, spaceId]);
      return rows[0] ? toAgreement(rows[0]) : undefined;
    },

    async lockCharge(tenantId, spaceId, period) {
      // Held until COMMIT or ROLLBACK. It also serializes the first charge of a month, when there is no row to lock.
      await query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`rentals:charge:${tenantId}:${spaceId}:${period}`]);
    },

    async findChargeByRequestId(requestId) {
      const { rows } = await query<ChargeRow>(`SELECT ${CHARGE_COLUMNS} FROM rental_charges WHERE request_id = $1 AND annulment IS NULL`, [requestId]);
      return rows[0] ? toCharge(rows[0]) : undefined;
    },

    async isMonthCharged(tenantId, spaceId, period) {
      const { rowCount } = await query('SELECT 1 FROM rental_charges WHERE tenant_id = $1 AND space_id = $2 AND period = $3 AND annulment IS NULL', [tenantId, spaceId, period]);
      return (rowCount ?? 0) > 0;
    },

    nextReceiptNumber: () => receiptCounter.next(client),

    insertCharge(charge) {
      return translating(async () => {
        await query(
          `INSERT INTO rental_charges (id, receipt_number, request_id, tenant_id, tenant_name, space_id, space_name, agreement_id, period, amount, method,
             transfer_reference, transfer_date, charge_date, created_by, created_at, annulment)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb)`,
          [
            charge.id,
            charge.receiptNumber,
            charge.requestId,
            charge.tenantId,
            charge.tenantName,
            charge.spaceId,
            charge.spaceName,
            charge.agreementId,
            charge.period,
            charge.amount,
            charge.method,
            charge.transferReference ?? null,
            charge.transferDate ?? null,
            charge.date,
            charge.createdBy,
            charge.createdAt,
            charge.annulment ? JSON.stringify(charge.annulment) : null,
          ],
        );
      });
    },

    async lockChargeForAnnulment(id) {
      const { rows } = await query<ChargeRow>(`SELECT ${CHARGE_COLUMNS} FROM rental_charges WHERE id = $1 FOR UPDATE`, [id]);
      return rows[0] ? toCharge(rows[0]) : undefined;
    },

    async annulCharge(id, annulment) {
      const { rows } = await query<ChargeRow>(`UPDATE rental_charges SET annulment = $2::jsonb WHERE id = $1 RETURNING ${CHARGE_COLUMNS}`, [id, JSON.stringify(annulment)]);
      return toCharge(rows[0]!);
    },
  };
}

/**
 * Rentals live in PostgreSQL (migration 105). Every catalog change and every charge is one transaction: the checks
 * run under row locks (and, for charges, an advisory lock per tenant, space and month), the constraints are the last
 * word on uniqueness, and a charge takes its receipt number from the shared counter last.
 */
export function createPgRentalRepository(pool: pg.Pool): RentalRepository {
  const db = pool as Queryable;
  return {
    async read(): Promise<RentalData> {
      const [spaces, tenants, agreements, charges] = await Promise.all([
        db.query<RentalSpace & Timestamped>(`SELECT ${SPACE_COLUMNS} FROM rental_spaces ORDER BY seq`),
        db.query<Parameters<typeof toTenant>[0]>(`SELECT ${TENANT_COLUMNS} FROM rental_tenants ORDER BY seq`),
        db.query<RentalAgreement & Timestamped>(`SELECT ${AGREEMENT_COLUMNS} FROM rental_agreements ORDER BY seq`),
        db.query<ChargeRow>(`SELECT ${CHARGE_COLUMNS} FROM rental_charges ORDER BY seq`),
      ]);
      return {
        spaces: spaces.rows.map(toSpace),
        tenants: tenants.rows.map(toTenant),
        agreements: agreements.rows.map(toAgreement),
        charges: charges.rows.map(toCharge),
      };
    },
    async listCharges() {
      const { rows } = await db.query<ChargeRow>(`SELECT ${CHARGE_COLUMNS} FROM rental_charges ORDER BY seq`);
      return rows.map(toCharge);
    },
    inTransaction: (work) => withTransaction(pool, (client) => work(transactionOn(client))),
  };
}

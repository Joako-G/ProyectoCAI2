import type pg from 'pg';
import { withTransaction, type Queryable } from '../../database/transaction.js';
import type { AccountStanding } from '../payments/payment.types.js';
import type { StandingRepository } from './standing.repository.js';
import { assertStandings } from './standing.shape.js';
import type { StandingChange, StandingsData, StoredStanding } from './standing.types.js';

interface MemberRow {
  memberId: string;
  standing: AccountStanding;
  since: string;
  dueMonths: number;
  lastPaymentOn: string | null;
}

interface HistoryRow {
  memberId: string;
  from: AccountStanding | null;
  to: AccountStanding;
  on: string;
  recordedAt: Date;
}

// Dates leave the database as text so a club date never passes through a JavaScript Date and its time zone.
const MEMBER_COLUMNS = 'member_id AS "memberId", standing, since::text AS since, due_months AS "dueMonths", last_payment_on::text AS "lastPaymentOn"';
const HISTORY_COLUMNS = 'member_id AS "memberId", from_standing AS "from", to_standing AS "to", changed_on::text AS "on", recorded_at AS "recordedAt"';

// One lock for the whole snapshot: the daily run and "Actualizar ahora" (and two servers) take turns.
const APPLY_LOCK = 'standings:apply';

// One query at a time: `client` is a single transaction connection, which must not run queries in parallel.
async function readAll(client: Queryable): Promise<StandingsData> {
  const members = await client.query<MemberRow>(`SELECT ${MEMBER_COLUMNS} FROM member_standings`);
  const history = await client.query<HistoryRow>(`SELECT ${HISTORY_COLUMNS} FROM standing_history ORDER BY seq`);
  const run = await client.query<{ evaluatedAt: Date }>('SELECT evaluated_at AS "evaluatedAt" FROM standing_run');
  const entries: Record<string, StoredStanding> = {};
  for (const { memberId, ...entry } of members.rows) entries[memberId] = entry;
  const changes: StandingChange[] = history.rows.map(({ recordedAt, ...row }) => ({ ...row, recordedAt: recordedAt.toISOString() }));
  // A stored row that fails the checks is refused before anyone reads or changes it, like a wrong JSON file was.
  return assertStandings({ evaluatedAt: run.rows[0]?.evaluatedAt.toISOString() ?? null, members: entries, history: changes }, 'in the database');
}

const sameStanding = (a: StoredStanding, b: StoredStanding) =>
  a.standing === b.standing && a.since === b.since && a.dueMonths === b.dueMonths && a.lastPaymentOn === b.lastPaymentOn;

async function write(client: Queryable, current: StandingsData, next: StandingsData): Promise<void> {
  const changed = Object.entries(next.members).filter(([memberId, entry]) => !current.members[memberId] || !sameStanding(current.members[memberId], entry));
  if (changed.length > 0) {
    await client.query(
      `INSERT INTO member_standings (member_id, standing, since, due_months, last_payment_on)
       SELECT * FROM unnest($1::text[], $2::text[], $3::date[], $4::int[], $5::date[])
       ON CONFLICT (member_id) DO UPDATE
         SET standing = EXCLUDED.standing, since = EXCLUDED.since, due_months = EXCLUDED.due_months, last_payment_on = EXCLUDED.last_payment_on`,
      [changed.map(([id]) => id), changed.map(([, e]) => e.standing), changed.map(([, e]) => e.since), changed.map(([, e]) => e.dueMonths), changed.map(([, e]) => e.lastPaymentOn)],
    );
  }
  // A member the run no longer tracks (left or went inactive) is dropped; their history stays.
  await client.query('DELETE FROM member_standings WHERE member_id <> ALL($1::text[])', [Object.keys(next.members)]);

  const added = next.history.slice(current.history.length);
  if (added.length > 0) {
    // WITH ORDINALITY keeps the entries in the order they were given, so `seq` follows it.
    await client.query(
      `INSERT INTO standing_history (member_id, from_standing, to_standing, changed_on, recorded_at)
       SELECT member_id, from_standing, to_standing, changed_on, recorded_at
         FROM unnest($1::text[], $2::text[], $3::text[], $4::date[], $5::timestamptz[]) WITH ORDINALITY AS t(member_id, from_standing, to_standing, changed_on, recorded_at, n)
        ORDER BY n`,
      [added.map((c) => c.memberId), added.map((c) => c.from), added.map((c) => c.to), added.map((c) => c.on), added.map((c) => c.recordedAt)],
    );
  }

  if (next.evaluatedAt === null) await client.query('DELETE FROM standing_run');
  else {
    await client.query('INSERT INTO standing_run (evaluated_at) VALUES ($1) ON CONFLICT (id) DO UPDATE SET evaluated_at = EXCLUDED.evaluated_at', [next.evaluatedAt]);
  }
}

/** The standings live in PostgreSQL (migration 106): one row per tracked member, an append-only history and the last run's instant. */
export function createPgStandingRepository(pool: pg.Pool): StandingRepository {
  return {
    // One snapshot for the three reads, so a run that commits in between cannot show half of itself.
    read: () =>
      withTransaction(pool, async (client) => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        return readAll(client);
      }),
    apply: (compute) =>
      withTransaction(pool, async (client) => {
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [APPLY_LOCK]);
        const current = await readAll(client);
        const next = assertStandings(compute(current), 'result');
        if (next.history.length < current.history.length) throw new Error('The standing history is append-only: a run cannot drop earlier history');
        await write(client, current, next);
        return next;
      }),
  };
}

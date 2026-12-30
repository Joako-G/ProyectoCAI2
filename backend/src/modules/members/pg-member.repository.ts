import type pg from 'pg';
import { collectionChanges, lockTable } from '../../database/collection-changes.js';
import { withTransaction, type Queryable } from '../../database/transaction.js';
import type { MemberRepository } from './member.repository.js';
import type { ConsentForm, Member, MemberConsent } from './member.types.js';

interface MemberRow {
  id: string;
  memberNumber: string;
  firstName: string;
  lastName: string;
  dni: string;
  // NULL when the member was loaded without it (migration 207).
  birthDate: string | null;
  memberSince: string;
  whatsapp: string;
  disciplineIds: string[];
  disciplineCategories: Member['disciplineCategories'];
  email: string | null;
  guardian: Member['guardian'] | null;
  status: Member['status'];
  deactivation: Member['deactivation'] | null;
  disciplinesChangedOn: string | null;
  consentForm: ConsentForm | null;
  consentTextVersion: string | null;
  consentGivenOn: string | null;
  consentRecordedBy: string | null;
  consentRecordedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

// Dates leave the database as text so a club date never passes through a JavaScript Date and its time zone.
const COLUMNS = `id, member_number AS "memberNumber", first_name AS "firstName", last_name AS "lastName", dni,
  birth_date::text AS "birthDate", member_since::text AS "memberSince", whatsapp, discipline_ids AS "disciplineIds",
  discipline_categories AS "disciplineCategories",
  email, guardian, status, deactivation, disciplines_changed_on::text AS "disciplinesChangedOn",
  consent_form AS "consentForm", consent_text_version AS "consentTextVersion", consent_given_on::text AS "consentGivenOn",
  consent_recorded_by AS "consentRecordedBy", consent_recorded_at AS "consentRecordedAt", created_at AS "createdAt", updated_at AS "updatedAt"`;

// `jsonb` returns the keys in an order of its own; the member's disciplines give the one every other reader has.
function inDisciplineOrder(categories: Member['disciplineCategories'], disciplineIds: readonly string[]): Member['disciplineCategories'] {
  return Object.fromEntries(disciplineIds.filter((id) => Object.hasOwn(categories, id)).map((id) => [id, categories[id]!]));
}

// Optional fields that are absent are not part of the member, as they were not part of the JSON record.
function toMember(row: MemberRow): Member {
  const {
    birthDate, disciplineCategories, email, guardian, deactivation, disciplinesChangedOn, consentForm, consentTextVersion, consentGivenOn, consentRecordedBy,
    consentRecordedAt, createdAt, updatedAt, ...required
  } = row;
  // The columns are all set or all empty (a CHECK of the table), so the form says whether there is a consent.
  const consent: MemberConsent | undefined =
    consentForm === null
      ? undefined
      : {
          form: consentForm,
          ...(consentTextVersion !== null && { textVersion: consentTextVersion }),
          givenOn: consentGivenOn!,
          recordedBy: consentRecordedBy!,
          recordedAt: consentRecordedAt!.toISOString(),
        };
  return {
    ...required,
    disciplineCategories: inDisciplineOrder(disciplineCategories, required.disciplineIds),
    ...(birthDate !== null && { birthDate }),
    ...(email !== null && { email }),
    ...(guardian !== null && { guardian }),
    ...(deactivation !== null && { deactivation }),
    ...(disciplinesChangedOn !== null && { disciplinesChangedOn }),
    ...(consent && { consent }),
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}

/** The five consent columns of an `INSERT`, in table order; all NULL when the member has no consent. */
export function consentColumns(consent: MemberConsent | undefined): unknown[] {
  return [consent?.form ?? null, consent?.textVersion ?? null, consent?.givenOn ?? null, consent?.recordedBy ?? null, consent?.recordedAt ?? null];
}

async function readAll(client: Queryable): Promise<Member[]> {
  const { rows } = await client.query<MemberRow>(`SELECT ${COLUMNS} FROM members ORDER BY seq`);
  return rows.map(toMember);
}

async function upsert(client: Queryable, member: Member): Promise<void> {
  await client.query(
    `INSERT INTO members (id, member_number, first_name, last_name, dni, birth_date, discipline_categories, member_since, whatsapp, discipline_ids,
                          email, guardian, status, deactivation, disciplines_changed_on, created_at, updated_at,
                          consent_form, consent_text_version, consent_given_on, consent_recorded_by, consent_recorded_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12::jsonb, $13, $14::jsonb, $15, $16, $17, $18, $19, $20, $21, $22)
     ON CONFLICT (id) DO UPDATE SET
       member_number = EXCLUDED.member_number, first_name = EXCLUDED.first_name, last_name = EXCLUDED.last_name, dni = EXCLUDED.dni,
       birth_date = EXCLUDED.birth_date, discipline_categories = EXCLUDED.discipline_categories, member_since = EXCLUDED.member_since,
       whatsapp = EXCLUDED.whatsapp, discipline_ids = EXCLUDED.discipline_ids, email = EXCLUDED.email, guardian = EXCLUDED.guardian,
       status = EXCLUDED.status, deactivation = EXCLUDED.deactivation, disciplines_changed_on = EXCLUDED.disciplines_changed_on,
       created_at = EXCLUDED.created_at, updated_at = EXCLUDED.updated_at,
       consent_form = EXCLUDED.consent_form, consent_text_version = EXCLUDED.consent_text_version,
       consent_given_on = EXCLUDED.consent_given_on, consent_recorded_by = EXCLUDED.consent_recorded_by,
       consent_recorded_at = EXCLUDED.consent_recorded_at`,
    [
      member.id, member.memberNumber, member.firstName, member.lastName, member.dni, member.birthDate ?? null, JSON.stringify(member.disciplineCategories), member.memberSince,
      member.whatsapp, member.disciplineIds, member.email ?? null, member.guardian ? JSON.stringify(member.guardian) : null, member.status,
      member.deactivation ? JSON.stringify(member.deactivation) : null, member.disciplinesChangedOn ?? null, member.createdAt, member.updatedAt,
      ...consentColumns(member.consent),
    ],
  );
}

/**
 * Members live in PostgreSQL (migration 200). `mutate` keeps the port the service was written against: it reads the
 * rows, runs the change, and writes back only what changed, all in one transaction under a lock on the table. The
 * unique DNI and member number are the backstop of the service's own checks.
 */
export function createPgMemberRepository(pool: pg.Pool): MemberRepository {
  return {
    list: () => readAll(pool),
    mutate: (change) =>
      withTransaction(pool, async (client) => {
        await lockTable(client, 'members');
        const before = await readAll(client);
        const outcome = change(before);
        const { upserts, removedIds } = collectionChanges(before, outcome.members);
        if (removedIds.length > 0) await client.query('DELETE FROM members WHERE id = ANY($1::text[])', [removedIds]);
        for (const member of upserts) await upsert(client, member);
        return outcome.result;
      }),
  };
}

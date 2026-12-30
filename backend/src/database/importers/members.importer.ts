import { consentColumns } from '../../modules/members/pg-member.repository.js';
import { assertMembers } from '../../modules/members/member.shape.js';
import type { StoreImporter } from '../importer.js';
import { readJsonFileIfPresent } from './json-file.js';

/**
 * Imports `members.json` in file order, keeping ids, member numbers, deactivations and the consent a member has (a member without one stays without). Idempotent: a member whose id is
 * already stored is skipped and left as it is. A different member that takes a stored DNI or member number breaks a
 * unique constraint and stops the import, writing nothing (the importers share one transaction).
 */
export function createMembersImporter(filePath: string): StoreImporter {
  return {
    store: 'members',
    async run({ client }) {
      const parsed = await readJsonFileIfPresent(filePath);
      if (parsed === undefined) return { read: 0, inserted: 0, skipped: 0 };
      const members = assertMembers(parsed, `file ${filePath}`);
      let inserted = 0;
      for (const member of members) {
        try {
          const result = await client.query(
            `INSERT INTO members (id, member_number, first_name, last_name, dni, birth_date, discipline_categories, member_since, whatsapp, discipline_ids,
                                  email, guardian, status, deactivation, disciplines_changed_on, created_at, updated_at,
                                  consent_form, consent_text_version, consent_given_on, consent_recorded_by, consent_recorded_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12::jsonb, $13, $14::jsonb, $15, $16, $17, $18, $19, $20, $21, $22)
             ON CONFLICT (id) DO NOTHING`,
            [
              member.id, member.memberNumber, member.firstName, member.lastName, member.dni, member.birthDate ?? null, JSON.stringify(member.disciplineCategories), member.memberSince,
              member.whatsapp, member.disciplineIds, member.email ?? null, member.guardian ? JSON.stringify(member.guardian) : null, member.status,
              member.deactivation ? JSON.stringify(member.deactivation) : null, member.disciplinesChangedOn ?? null, member.createdAt, member.updatedAt,
              ...consentColumns(member.consent),
            ],
          );
          inserted += result.rowCount ?? 0;
        } catch (error) {
          throw new Error(`Could not import member ${member.id} (members): ${(error as Error).message}`);
        }
      }
      return { read: members.length, inserted, skipped: members.length - inserted };
    },
  };
}

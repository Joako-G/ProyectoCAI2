import { assertDisciplines } from '../../modules/disciplines/discipline.shape.js';
import { foldText } from '../../shared/text.js';
import type { StoreImporter } from '../importer.js';
import { readJsonFileIfPresent } from './json-file.js';

/**
 * Imports `disciplines.json` in file order. Records of the older shapes (a single `teacherName`, no trial class
 * settings) are stored in the current one. Idempotent: a discipline whose id is already stored is skipped. A different
 * discipline whose name collides with a stored one (ignoring case and accents) stops the import, writing nothing.
 */
export function createDisciplinesImporter(filePath: string): StoreImporter {
  return {
    store: 'disciplines',
    async run({ client }) {
      const parsed = await readJsonFileIfPresent(filePath);
      if (parsed === undefined) return { read: 0, inserted: 0, skipped: 0 };
      const disciplines = assertDisciplines(parsed, `file ${filePath}`);
      let inserted = 0;
      for (const discipline of disciplines) {
        try {
          const result = await client.query(
            `INSERT INTO disciplines (id, name, name_key, status, teachers, lead_teacher, lead_teacher_id, trial_class_price, trial_class_limit, created_at, deactivated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
             ON CONFLICT (id) DO NOTHING`,
            [
              discipline.id, discipline.name, foldText(discipline.name), discipline.status, discipline.teachers, discipline.leadTeacher,
              discipline.leadTeacherId ?? null, discipline.trialClassPrice ?? null, discipline.trialClassLimit, discipline.createdAt ?? null,
              discipline.deactivatedAt ?? null,
            ],
          );
          inserted += result.rowCount ?? 0;
        } catch (error) {
          throw new Error(`Could not import discipline ${discipline.id} (disciplines): ${(error as Error).message}`);
        }
      }
      return { read: disciplines.length, inserted, skipped: disciplines.length - inserted };
    },
  };
}

import { CONSENT_FORMS, type Member } from './member.types.js';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isText(value: unknown): value is string {
  return typeof value === 'string';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// A consent is complete: how it was given, the day, who recorded it and when; only a virtual one has the text version.
function isWellShapedConsent(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (!CONSENT_FORMS.includes(value.form as never)) return false;
  if (value.form === 'virtual' ? !(isText(value.textVersion) && value.textVersion !== '') : value.textVersion !== undefined) return false;
  if (!isText(value.givenOn) || !DATE_PATTERN.test(value.givenOn)) return false;
  return isText(value.recordedBy) && value.recordedBy !== '' && isText(value.recordedAt) && !Number.isNaN(Date.parse(value.recordedAt));
}

/** A record of `members.json`: the file predates migration 217, so a member holds one `category` for every discipline. */
type StoredMember = Omit<Member, 'disciplineIds' | 'disciplineCategories'> & { category: string; disciplineIds?: string[] };

function isWellShaped(value: unknown): value is StoredMember {
  if (!isRecord(value)) return false;
  const required = ['id', 'memberNumber', 'firstName', 'lastName', 'dni', 'whatsapp', 'createdAt', 'updatedAt'] as const;
  if (!required.every((field) => isText(value[field]) && value[field] !== '')) return false;
  // Absent means the birth date is unknown (migration 207); when it is there it must still be a real date.
  if (value.birthDate !== undefined && !(isText(value.birthDate) && DATE_PATTERN.test(value.birthDate))) return false;
  if (!isText(value.memberSince) || !DATE_PATTERN.test(value.memberSince)) return false;
  // Any name with something in it: the categories are rows now (migration 209) and a stored member may hold a retired
  // one, so the name is not checked against a list. Blank, whitespace included, is a broken record.
  if (typeof value.category !== 'string' || value.category.trim() === '') return false;
  if (value.status !== 'active' && value.status !== 'inactive') return false;
  // A member stored before disciplines existed has no list; it reads as unassigned.
  if (value.disciplineIds !== undefined && !(Array.isArray(value.disciplineIds) && value.disciplineIds.every(isText))) return false;
  if (value.disciplinesChangedOn !== undefined && !(isText(value.disciplinesChangedOn) && DATE_PATTERN.test(value.disciplinesChangedOn))) return false;
  if (value.email !== undefined && !isText(value.email)) return false;
  if (value.guardian !== undefined && !(isRecord(value.guardian) && isText(value.guardian.name) && isText(value.guardian.contact))) return false;
  if (value.consent !== undefined && value.consent !== null && !isWellShapedConsent(value.consent)) return false;
  const { deactivation } = value;
  return deactivation === undefined || (isRecord(deactivation) && isText(deactivation.date) && DATE_PATTERN.test(deactivation.date) && isText(deactivation.reason));
}

/**
 * Checks what was read from `members.json` before the importer uses it, gives a member stored before disciplines
 * existed an empty list, and turns their single category into that category in each of their disciplines, as migration
 * 217 did with the stored ones. `source` names where the value came from, for the message.
 */
export function assertMembers(value: unknown, source: string): Member[] {
  if (!Array.isArray(value)) throw new Error(`Invalid members ${source}: it must contain a JSON array of members`);
  const bad = value.findIndex((member) => !isWellShaped(member));
  if (bad !== -1) throw new Error(`Invalid members ${source}: element ${bad} is not a member`);
  return (value as StoredMember[]).map(({ category, disciplineIds = [], ...member }) => ({
    ...member,
    disciplineIds,
    disciplineCategories: Object.fromEntries(disciplineIds.map((id) => [id, category])),
  }));
}

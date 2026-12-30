/**
 * The NAME of one of the categories the secretaries manage (`member_categories`, migration 209), not a fixed set:
 * the federations change them, so a member holds whatever name the table had when it was saved. A name
 * the secretary later retires stays on the members that hold it, which is why this is never narrowed to a union.
 */
export type MemberCategory = string;
export type MemberStatus = 'active' | 'inactive';

export interface Guardian {
  name: string;
  contact: string;
}

export interface Deactivation {
  date: string;
  reason: string;
}

export interface MemberInput {
  firstName: string;
  lastName: string;
  dni: string;
  // Optional while the club loads members whose date nobody has (migration 207). Absent means unknown, never a
  // placeholder: the age checks, the category check and the minor rules are skipped for such a member, and the
  // categories are then whatever the secretary chose. Completing it later re-enables all of them for that member.
  birthDate?: string;
  memberSince: string;
  whatsapp: string;
  disciplineIds: string[];
  // The category held in each discipline, by discipline id (migration 217). A discipline with no entry has none, which
  // is allowed: the discipline may have no category for the member's age yet.
  disciplineCategories: Record<string, MemberCategory>;
  email?: string;
  guardian?: Guardian;
}

export const CONSENT_FORMS = ['virtual', 'paper'] as const;
export type ConsentForm = (typeof CONSENT_FORMS)[number];

// What the secretary sends: the form, and for a virtual consent the text version shown and that it was accepted.
export interface ConsentInput {
  form: ConsentForm;
  textVersion?: string;
  accepted?: boolean;
  // Paper only: the date on the signed form. A virtual consent is given on the registration day.
  givenOn?: string;
}

// The consent to the processing of personal data (RNF-09). No personal data: only how, when and who recorded it.
export interface MemberConsent {
  form: ConsentForm;
  // Only a virtual consent has the text version the member accepted.
  textVersion?: string;
  // Club-calendar date (YYYY-MM-DD) the member gave it.
  givenOn: string;
  recordedBy: string;
  recordedAt: string;
}

// What an edit sends: every field of the member. The categories may be left out, which means none.
export interface MemberUpdateInput extends Omit<MemberInput, 'disciplineCategories'> {
  disciplineCategories?: MemberInput['disciplineCategories'];
}

// A new member is registered with its consent, unless the caller is the seed or the importer.
export interface MemberCreateInput extends MemberUpdateInput {
  consent?: ConsentInput;
}

export interface Member extends MemberInput {
  id: string;
  memberNumber: string;
  status: MemberStatus;
  deactivation?: Deactivation;
  // Absent means the member has no consent yet (every member stored before RNF-09). The API always shows `consent: null`.
  consent?: MemberConsent;
  // Club-calendar date (YYYY-MM-DD) the set of disciplines last changed; system-set, not editable input.
  // Absent on legacy records.
  disciplinesChangedOn?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MemberListQuery {
  search?: string;
  status?: MemberStatus;
  disciplineId?: string;
  consent?: 'missing';
}

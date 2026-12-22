// Mirrors the backend response shape (backend/src/modules/members/member.types.ts).
/**
 * The NAME of a category the secretaries manage in Configuración, not one of a fixed set: the basketball
 * federation renames and re-ranges them (backend migration 209). A member keeps the name they were saved with,
 * even after that category is retired.
 */
export type MemberCategory = string;
export type MemberStatus = 'active' | 'inactive';
export type MemberStatusFilter = MemberStatus | 'all';

export interface Guardian {
  name: string;
  contact: string;
}

export interface Deactivation {
  date: string;
  reason: string;
}

/** Personal data sent on create and update (the backend replaces all personal fields on update). */
export interface MemberInput {
  firstName: string;
  lastName: string;
  dni: string;
  /** Optional while the club loads members whose date nobody has; absent means unknown, never a placeholder. */
  birthDate?: string;
  category: MemberCategory;
  memberSince: string;
  whatsapp: string;
  /** Ids of the assigned disciplines; at least one is required. Legacy members read as `[]`. */
  disciplineIds: string[];
  email?: string;
  guardian?: Guardian;
}

/** How the member gave the consent to the processing of personal data (RNF-09). */
export type ConsentForm = 'virtual' | 'paper';

/** Sent to register a consent: a virtual one names the text version shown and that it was accepted; a paper one the signing date. */
export interface ConsentInput {
  form: ConsentForm;
  textVersion?: string;
  accepted?: boolean;
  givenOn?: string;
}

/** The consent a member has; no personal data. A member without one reads `consent: null`. */
export interface MemberConsent {
  form: ConsentForm;
  /** Only a virtual consent has the text version the member accepted. */
  textVersion?: string;
  /** Club date (`YYYY-MM-DD`) it was given. */
  givenOn: string;
  recordedBy: string;
  recordedAt: string;
}

/** A new member is registered together with its consent. */
export interface MemberCreateInput extends MemberInput {
  consent: ConsentInput;
}

export interface Member extends MemberInput {
  id: string;
  memberNumber: string;
  status: MemberStatus;
  deactivation?: Deactivation;
  /** `null` until the member gives it (every member stored before RNF-09). */
  consent: MemberConsent | null;
  createdAt: string;
  updatedAt: string;
}

export interface MemberListQuery {
  search: string;
  status: MemberStatusFilter;
  /** Only members assigned to this discipline; empty or missing means every discipline. */
  disciplineId?: string;
  /** `missing`: only the members that have no consent yet. */
  consent?: 'missing';
}

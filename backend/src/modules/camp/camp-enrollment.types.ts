export const CAMP_TURNOS = ['morning', 'afternoon'] as const;
export type CampTurno = (typeof CAMP_TURNOS)[number];

/** A person other than the parents who may pick the child up. */
export interface PickupPerson {
  fullName: string;
  /** Normalized: digits only. */
  dni: string;
  relationship: string;
}

/** The consent of the signed paper form (RNF-09). It is never overwritten. */
export interface CampConsent {
  guardianName: string;
  /** The date on the signed form, YYYY-MM-DD. */
  givenOn: string;
  recordedBy: string;
  /** ISO instant. */
  recordedAt: string;
}

/** What the secretary types about the child and the period. Dates are `YYYY-MM-DD`; phones are ten digits. */
export interface CampEnrollmentInput {
  firstName: string;
  lastName: string;
  /** Normalized: digits only. */
  dni: string;
  birthDate: string;
  address: string;
  ownPhone?: string;
  fatherPhone?: string;
  motherPhone?: string;
  email?: string;
  turno: CampTurno;
  /** The id of one of the season's prices. */
  modality: string;
  startsOn: string;
  /** The last day, only read for a price per day; every other price decides it. */
  endsOn?: string;
  /** Empty when only the parents may pick the child up. */
  pickupPersons: PickupPerson[];
}

export interface NewCampEnrollmentInput extends CampEnrollmentInput {
  consent: Pick<CampConsent, 'guardianName' | 'givenOn'>;
}

/** One child enrolled for one period of the summer camp. The medical record is a separate record. */
export interface CampEnrollment extends CampEnrollmentInput {
  id: string;
  /** The name the price had when the modality was chosen. */
  modalityName: string;
  /** The last day of the period, inclusive. */
  endsOn: string;
  /** The member that had the same DNI when the enrollment was recorded. */
  memberId?: string;
  consent: CampConsent;
  /** ISO instant the medical record was deleted by the season purge; no record can be stored after it. */
  medicalPurgedAt?: string;
  createdBy: string;
  /** ISO instant. */
  createdAt: string;
}

/** Optional filters of the list, combinable. `date`, `from` and `to` select by the enrolled days; `dni` matches a part. */
export interface CampEnrollmentQuery {
  turno?: CampTurno;
  modality?: string;
  date?: string;
  from?: string;
  to?: string;
  dni?: string;
}

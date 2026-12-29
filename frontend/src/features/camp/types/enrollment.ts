/** Mirrors backend/src/modules/camp/camp-enrollment.types.ts. Dates are `YYYY-MM-DD`. */
export type CampTurno = 'morning' | 'afternoon';

/** A person other than the parents who may pick the child up. */
export interface PickupPerson {
  fullName: string;
  dni: string;
  relationship: string;
}

/** The body of an edit. */
export interface CampEnrollmentInput {
  firstName: string;
  lastName: string;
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
  /** The last day, only sent for a price per day. */
  endsOn?: string;
  pickupPersons: PickupPerson[];
}

/** A new enrollment also carries the consent of the signed paper form. */
export interface NewCampEnrollmentInput extends CampEnrollmentInput {
  consent: { guardianName: string; givenOn: string };
}

export interface CampEnrollment extends CampEnrollmentInput {
  id: string;
  /** The name the price had when it was chosen. */
  modalityName: string;
  /** Inclusive. */
  endsOn: string;
  /** Present when the child is a member. */
  memberId?: string;
  consent: { guardianName: string; givenOn: string; recordedBy: string; recordedAt: string };
  /** ISO instant the medical record was deleted at the end of the season. */
  medicalPurgedAt?: string;
  createdBy: string;
  createdAt: string;
}

/** The list filters; an empty value means no filter. */
export interface CampEnrollmentFilters {
  turno: CampTurno | '';
  modality: string;
  date: string;
  dni: string;
}

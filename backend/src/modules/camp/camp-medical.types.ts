/**
 * The medical record of the paper form, one per enrollment: health data of a minor (sensitive under Ley 25.326). It is
 * only served to who may read it, and never copied into the audit log, a list or an error. A detail is empty when its
 * answer is no.
 */
export interface CampMedicalInput {
  /** Blood group and factor, as written; empty when unknown. */
  bloodType: string;
  allergic: boolean;
  allergyDetail: string;
  asthmatic: boolean;
  epileptic: boolean;
  heartCondition: boolean;
  heartConditionDetail: string;
  jointBoneCondition: boolean;
  jointBoneConditionDetail: string;
  eatingDisorder: boolean;
  eatingDisorderDetail: string;
  healthRecommendations: string;
  takesMedication: boolean;
  medicationDetail: string;
  /** The parent or guardian who signed the form. */
  signedBy: string;
}

export interface CampMedicalRecord extends CampMedicalInput {
  enrollmentId: string;
  updatedBy: string;
  /** ISO instant. */
  updatedAt: string;
}

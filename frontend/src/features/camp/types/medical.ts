/** Mirrors backend/src/modules/camp/camp-medical.types.ts. Health data of a minor: only for `camp:medical`. */
export interface CampMedicalInput {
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
  signedBy: string;
}

export interface CampMedicalRecord extends CampMedicalInput {
  enrollmentId: string;
  updatedBy: string;
  updatedAt: string;
}

import { describe, expect, it } from 'vitest';
import { buildMedicalRecord } from '../test/fixtures';
import { toMedicalFormValues, validateMedicalForm } from './medical-validation';

describe('validateMedicalForm', () => {
  it('asks every yes or no question and the signature of a new record', () => {
    const { errors, input } = validateMedicalForm(toMedicalFormValues());
    expect(input).toBeUndefined();
    expect(Object.keys(errors).sort()).toEqual([
      'allergic', 'asthmatic', 'eatingDisorder', 'epileptic', 'heartCondition', 'jointBoneCondition', 'signedBy', 'takesMedication',
    ]);
  });

  it('requires the detail when the answer is yes and drops it when it is no', () => {
    const values = toMedicalFormValues(buildMedicalRecord());
    expect(validateMedicalForm({ ...values, allergyDetail: ' ' }).errors).toHaveProperty('allergyDetail');
    const { input } = validateMedicalForm({ ...values, medicationDetail: 'Ibuprofeno' });
    expect(input).toMatchObject({ allergic: true, allergyDetail: 'Penicilina', takesMedication: false, medicationDetail: '' });
    expect(input).not.toHaveProperty('enrollmentId');
  });
});

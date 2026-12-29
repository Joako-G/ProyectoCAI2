import type { FocusEvent } from 'react';
import { DNI_INPUT_MAX_LENGTH, dniChars } from '../../../utils/input-limits';
import { MAX_NAME_LENGTH } from '../../members/utils/member-validation';
import type { PickupPerson } from '../types/enrollment';
import type { EnrollmentFormErrors } from '../utils/enrollment-validation';
import { CampField } from './CampField';

interface PickupPersonsFieldsProps {
  persons: PickupPerson[];
  errors: EnrollmentFormErrors;
  max: number;
  disabled: boolean;
  onChange: (persons: PickupPerson[]) => void;
  /** Called with the error key of a field, for example `pickupPersons.0.dni`, when the user leaves it. */
  onLeave: (key: string, event: FocusEvent) => void;
}

/** The rows of the persons, other than the parents, who may pick the child up. */
export function PickupPersonsFields({ persons, errors, max, disabled, onChange, onLeave }: PickupPersonsFieldsProps) {
  const update = (index: number, change: Partial<PickupPerson>) =>
    onChange(persons.map((person, position) => (position === index ? { ...person, ...change } : person)));

  return (
    <fieldset className="member-form__section" disabled={disabled}>
      <legend className="member-form__legend">Personas autorizadas a retirar</legend>
      <p className="member-form__hint">Los padres no necesitan figurar.</p>
      {persons.map((person, index) => {
        const number = index + 1;
        return (
          <div className="member-form__grid" key={index}>
            <CampField label={`Nombre y apellido (persona ${number})`} value={person.fullName} maxLength={MAX_NAME_LENGTH * 2} required error={errors[`pickupPersons.${index}.fullName`]} onBlur={(event) => onLeave(`pickupPersons.${index}.fullName`, event)} onChange={(fullName) => update(index, { fullName })} />
            <CampField label={`DNI (persona ${number})`} value={person.dni} maxLength={DNI_INPUT_MAX_LENGTH} required error={errors[`pickupPersons.${index}.dni`]} onBlur={(event) => onLeave(`pickupPersons.${index}.dni`, event)} onChange={(dni) => update(index, { dni: dniChars(dni) })} />
            <CampField label={`Parentesco (persona ${number})`} value={person.relationship} maxLength={MAX_NAME_LENGTH} required error={errors[`pickupPersons.${index}.relationship`]} onBlur={(event) => onLeave(`pickupPersons.${index}.relationship`, event)} onChange={(relationship) => update(index, { relationship })} />
            <div className="member-form__actions">
              <button type="button" className="button button--secondary" onClick={() => onChange(persons.filter((_, position) => position !== index))}>
                Quitar persona {number}
              </button>
            </div>
          </div>
        );
      })}
      {errors.pickupPersons ? <p className="form-field__error">{errors.pickupPersons}</p> : null}
      <div className="member-form__actions">
        <button type="button" className="button button--secondary" disabled={persons.length >= max} onClick={() => onChange([...persons, { fullName: '', dni: '', relationship: '' }])}>
          Agregar persona
        </button>
      </div>
    </fieldset>
  );
}

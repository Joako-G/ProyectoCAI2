import type { FocusEvent } from 'react';
import { DNI_INPUT_MAX_LENGTH, dniChars } from '../../../utils/input-limits';
import { MAX_NAME_LENGTH } from '../../members/utils/member-validation';
import type { PickupPerson } from '../types/enrollment';
import type { EnrollmentFormErrors } from '../utils/enrollment-validation';
import { CampField } from './CampField';
import { CampSection } from './CampSection';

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
    <CampSection title="Personas autorizadas a retirar" hint="Los padres no necesitan figurar." disabled={disabled}>
      {persons.length > 0 ? (
        <ul className="camp-rows camp-rows--persons">
          {persons.map((person, index) => {
            const suffix = `(persona ${index + 1})`;
            const field = (name: keyof PickupPerson) => ({
              labelSuffix: suffix,
              value: person[name],
              required: true,
              error: errors[`pickupPersons.${index}.${name}`],
              onBlur: (event: FocusEvent) => onLeave(`pickupPersons.${index}.${name}`, event),
            });
            return (
              <li key={index} className="camp-row">
                <CampField label="Nombre y apellido" {...field('fullName')} maxLength={MAX_NAME_LENGTH * 2} onChange={(fullName) => update(index, { fullName })} />
                <CampField label="DNI" {...field('dni')} inputMode="numeric" maxLength={DNI_INPUT_MAX_LENGTH} onChange={(dni) => update(index, { dni: dniChars(dni) })} />
                <CampField label="Parentesco" {...field('relationship')} maxLength={MAX_NAME_LENGTH} onChange={(relationship) => update(index, { relationship })} />
                <button type="button" className="button camp-link camp-link--danger" aria-label={`Quitar persona ${index + 1}`} onClick={() => onChange(persons.filter((_, position) => position !== index))}>
                  Quitar
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {errors.pickupPersons ? <p className="form-field__error">{errors.pickupPersons}</p> : null}
      <button type="button" className="button camp-link" disabled={persons.length >= max} onClick={() => onChange([...persons, { fullName: '', dni: '', relationship: '' }])}>
        Agregar persona
      </button>
    </CampSection>
  );
}

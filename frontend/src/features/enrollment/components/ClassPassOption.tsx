import { useId } from 'react';
import type { Discipline } from '../../disciplines/types/discipline';
import { disciplineNames } from '../../disciplines/utils/discipline-labels';
import { formatPesos } from '../../pricing/utils/pricing-format';

/** Mirrors `MAX_CLASSES` in backend/src/modules/payments/charge.ts. */
const MAX_CLASSES = 31;

interface ClassPassOptionProps {
  disciplineIds: string[];
  disciplines: Discipline[];
  /** What one class costs; absent when the offer ended after it was chosen. */
  price?: number;
  /** Classes per discipline, or undefined while the month is charged. */
  quantities?: Record<string, number>;
  disabled: boolean;
  onChange: (quantities: Record<string, number> | undefined) => void;
}

/**
 * Enrolling by class: instead of the month, the new member pays the enrollment and some classes of each discipline.
 * The amount is moved with buttons from 1 up, so there is no way to enter zero or leave it empty.
 */
export function ClassPassOption({ disciplineIds, disciplines, price, quantities, disabled, onChange }: ClassPassOptionProps) {
  const id = useId();
  const names = disciplineNames(disciplineIds, disciplines);
  const start = () => Object.fromEntries(disciplineIds.map((disciplineId) => [disciplineId, 1]));

  return (
    <div className="payments-period class-pass">
      <label className="payments-check">
        <input
          type="checkbox"
          checked={quantities !== undefined}
          disabled={disabled}
          aria-describedby={`${id}-hint`}
          onChange={(event) => onChange(event.target.checked ? start() : undefined)}
        />
        Cobrar por clase
      </label>
      <p id={`${id}-hint`} className="member-form__hint">
        Para quien ingresa a fin de mes: paga la inscripción y las clases a las que va a asistir, sin las cuotas de este
        mes. El mes que viene paga el mes completo.{price === undefined ? null : ` Cada clase cuesta ${formatPesos(price)}.`}
      </p>
      {quantities
        ? disciplineIds.map((disciplineId, index) => {
            const quantity = quantities[disciplineId] ?? 1;
            const set = (next: number) => onChange({ ...quantities, [disciplineId]: next });
            return (
              <div key={disciplineId} className="class-pass__row" role="group" aria-label={`Clases de ${names[index]}`}>
                <span className="class-pass__name">Clases de {names[index]}</span>
                <button type="button" className="class-pass__button" aria-label={`Quitar una clase de ${names[index]}`} disabled={disabled || quantity <= 1} onClick={() => set(quantity - 1)}>
                  −
                </button>
                <output className="class-pass__count">{quantity}</output>
                <button type="button" className="class-pass__button" aria-label={`Agregar una clase de ${names[index]}`} disabled={disabled || quantity >= MAX_CLASSES} onClick={() => set(quantity + 1)}>
                  +
                </button>
              </div>
            );
          })
        : null}
    </div>
  );
}

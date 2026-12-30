import { useId } from 'react';
import type { Category } from '../../categories/types/category';
import { rangeLabel } from '../../categories/utils/category-labels';
import type { DisciplineCategories } from '../types/member';
import { categoriesOf, categoryCoversAge, categoryErrorField, categoryOptionsFor, isBelowMinimumAge } from '../utils/member-category';
import { formatAge } from '../utils/member-format';
import type { FieldErrors } from '../utils/member-validation';

interface DisciplineCategoryFieldsProps {
  /** The disciplines chosen in the form, in the order they are listed. */
  disciplines: ReadonlyArray<{ id: string; label: string }>;
  /** Every category of the club; each field only offers the ones of its discipline. */
  categories: readonly Category[];
  value: DisciplineCategories;
  /** What the stored member holds: a retired category stays on offer to whoever has it. Empty for a new member. */
  held: DisciplineCategories;
  /** Undefined while the birth date is unknown: the secretary then chooses by hand. */
  age: number | undefined;
  errors: FieldErrors;
  onChange: (disciplineId: string, category: string) => void;
}

/** One category per chosen discipline. With a birth date it comes already set, as `settleCategories` left it. */
export function DisciplineCategoryFields({ disciplines, ...rest }: DisciplineCategoryFieldsProps) {
  if (disciplines.length === 0) return null;
  return (
    <div className="member-form__grid member-form__categories">
      {disciplines.map((discipline) => (
        <DisciplineCategoryField key={discipline.id} discipline={discipline} {...rest} />
      ))}
    </div>
  );
}

type FieldProps = Omit<DisciplineCategoryFieldsProps, 'disciplines'> & { discipline: { id: string; label: string } };

function DisciplineCategoryField({ discipline, categories, value, held, age, errors, onChange }: FieldProps) {
  const id = useId();
  const name = categoryErrorField(discipline.id);
  const error = errors[name];
  const chosen = value[discipline.id];
  const heldHere = held[discipline.id];
  const options = categoryOptionsFor(categoriesOf(discipline.id, categories), heldHere);
  const listed = options.some((option) => option.name === chosen);
  // Under the club's minimum age nothing fits; the birth date carries that error.
  const fits = (option: Category) => age === undefined || (!isBelowMinimumAge(age) && categoryCoversAge(option, age));
  const unlisted = chosen !== undefined && !listed;

  function hint(): string {
    if (unlisted) return `Tiene ${chosen}, que ya no está entre las categorías de la disciplina. La conserva hasta que elijas otra.`;
    if (options.length === 0) return 'La disciplina todavía no tiene categorías cargadas: queda sin categoría.';
    if (age === undefined) return 'Sin fecha de nacimiento: elegila a mano, o dejala sin categoría.';
    if (!chosen) return `Ninguna categoría de la disciplina corresponde a ${formatAge(age)}: queda sin categoría.`;
    if (heldHere !== undefined && heldHere !== chosen) return `Tenía ${heldHere}. Por la edad, ${formatAge(age)}, le corresponde esta.`;
    return `Le corresponde por la edad: ${formatAge(age)}.`;
  }

  return (
    <div className="form-field">
      <label htmlFor={id} className="form-field__label">
        Categoría en {discipline.label}
      </label>
      <select
        id={id}
        name={name}
        value={listed ? chosen : ''}
        disabled={options.length === 0}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error ${id}-hint` : `${id}-hint`}
        onChange={(event) => onChange(discipline.id, event.target.value)}
      >
        {listed && age !== undefined ? null : <option value="">{unlisted ? 'Elegir categoría' : 'Sin categoría'}</option>}
        {options.map((option) => (
          <option key={option.id} value={option.name} disabled={!fits(option)}>
            {option.name} ({rangeLabel(option)}){option.status === 'inactive' ? ' — inactiva' : ''}
          </option>
        ))}
      </select>
      {error ? (
        <p id={`${id}-error`} className="form-field__error">
          {error}
        </p>
      ) : null}
      <p id={`${id}-hint`} className="member-form__hint" aria-live="polite">
        {hint()}
      </p>
    </div>
  );
}

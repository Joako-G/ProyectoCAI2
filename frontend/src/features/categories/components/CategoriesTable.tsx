import type { Category } from '../types/category';
import type { Discipline } from '../../disciplines/types/discipline';
import { disciplineNames } from '../../disciplines/utils/discipline-labels';
import { NO_DISCIPLINE_LABEL, rangeLabel, STATUS_LABEL } from '../utils/category-labels';

interface CategoriesTableProps {
  categories: Category[];
  /** Whole catalog, to name the discipline of each category. */
  disciplines: readonly Discipline[];
  /** Whether to show the actions column. */
  canWrite: boolean;
  onEdit: (category: Category) => void;
  onDeactivate: (category: Category) => void;
  onReactivate: (category: Category) => void;
}

export function CategoriesTable({ categories, disciplines, canWrite, onEdit, onDeactivate, onReactivate }: CategoriesTableProps) {
  return (
    <table className="members-table members-table--stack">
      <caption className="visually-hidden">Listado de categorías</caption>
      <thead>
        <tr className="table-head">
          <th scope="col">Categoría</th>
          <th scope="col">Disciplina</th>
          <th scope="col">Edades</th>
          <th scope="col">Estado</th>
          {canWrite ? <th scope="col">Acciones</th> : null}
        </tr>
      </thead>
      <tbody>
        {categories.map((category) => (
          <tr key={category.id}>
            <td>
              <span className="members-table__name">{category.name}</span>
            </td>
            <td data-label="Disciplina">
              {category.disciplineId === undefined ? NO_DISCIPLINE_LABEL : disciplineNames([category.disciplineId], disciplines)[0]}
            </td>
            <td data-label="Edades">{rangeLabel(category)}</td>
            <td data-label="Estado">
              <span className={`status-chip status-chip--${category.status}`}>{STATUS_LABEL[category.status]}</span>
            </td>
            {canWrite ? <td>
              <div className="disciplines-table__actions">
                <button
                  type="button"
                  className="button button--secondary"
                  aria-label={`Editar ${category.name}`}
                  onClick={() => onEdit(category)}
                >
                  Editar
                </button>
                {category.status === 'active' ? (
                  <button
                    type="button"
                    className="button button--danger"
                    aria-label={`Dar de baja ${category.name}`}
                    onClick={() => onDeactivate(category)}
                  >
                    Dar de baja
                  </button>
                ) : (
                  <button
                    type="button"
                    className="button button--primary"
                    aria-label={`Reactivar ${category.name}`}
                    onClick={() => onReactivate(category)}
                  >
                    Reactivar
                  </button>
                )}
              </div>
            </td> : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

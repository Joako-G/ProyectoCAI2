import { useState } from 'react';
import type { FieldErrors } from '../../members/utils/member-validation';
import { ApiError, createCategory, deactivateCategory, reactivateCategory, updateCategory } from '../services/categories-api';
import type { Category, CategoryInput, CategoryStatusFilter } from '../types/category';
import { describeError, useCategoriesList } from '../hooks/useCategoriesList';
import { catalogDisciplines, useDisciplineCatalog } from '../../disciplines/hooks/useDisciplineCatalog';
import type { Discipline } from '../../disciplines/types/discipline';
import { overlappingCategory } from '../utils/category-conflicts';
import { nextSortOrder, rangeLabel } from '../utils/category-labels';
import { categoryToFormValues, emptyCategoryForm } from '../utils/category-validation';
import { CategoriesTable } from './CategoriesTable';
import { CategoryForm } from './CategoryForm';
import { CategoryStatusDialog } from './CategoryStatusDialog';

// No router: the open dialog is plain state, like the disciplines feature.
type Dialog =
  | { name: 'none' }
  | { name: 'create' }
  | { name: 'edit'; category: Category }
  | { name: 'deactivate'; category: Category }
  | { name: 'reactivate'; category: Category };

const FILTERS: ReadonlyArray<{ value: CategoryStatusFilter; label: string }> = [
  { value: 'all', label: 'Todas' },
  { value: 'active', label: 'Activas' },
  { value: 'inactive', label: 'Inactivas' },
];

/** By discipline, in the order of the catalog, keeping the secretary's own order inside each; the ones with none go last. */
function byDiscipline(categories: readonly Category[], disciplines: readonly Discipline[]): Category[] {
  const position = new Map(disciplines.map(({ id }, index) => [id, index]));
  const of = ({ disciplineId }: Category) => (disciplineId === undefined ? Infinity : (position.get(disciplineId) ?? disciplines.length));
  // Compared, not subtracted: two categories with no discipline would give NaN.
  return [...categories].sort((a, b) => (of(a) === of(b) ? 0 : of(a) < of(b) ? -1 : 1));
}

/**
 * The categories of each discipline (name and age range), which the federations change on their own schedule. This is
 * the only place they are defined: the member form shows the active one that covers the member's age.
 */
export function CategoriesView({ canWrite }: { canWrite: boolean }) {
  const [filter, setFilter] = useState<CategoryStatusFilter>('all');
  const { state, reload } = useCategoriesList();
  const disciplineCatalog = useDisciplineCatalog();
  const [dialog, setDialog] = useState<Dialog>({ name: 'none' });
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>();
  const [submitError, setSubmitError] = useState<string>();

  const close = () => {
    setDialog({ name: 'none' });
    setFieldErrors(undefined);
    setSubmitError(undefined);
  };

  const open = (next: Dialog) => {
    setFieldErrors(undefined);
    setSubmitError(undefined);
    setDialog(next);
  };

  // Every write re-reads the list, so the screen shows what the server stored and never a guess.
  const run = async (write: () => Promise<unknown>) => {
    setSaving(true);
    setFieldErrors(undefined);
    setSubmitError(undefined);
    try {
      await write();
      close();
      reload();
    } catch (error: unknown) {
      // `fieldErrors` is always present, empty when the failure belongs to no single field (a duplicated name).
      if (error instanceof ApiError && Object.keys(error.fieldErrors).length > 0) setFieldErrors(error.fieldErrors);
      else setSubmitError(describeError(error));
    } finally {
      setSaving(false);
    }
  };

  const save = (input: CategoryInput) =>
    run(() => (dialog.name === 'edit' ? updateCategory(dialog.category.id, input) : createCategory(input)));

  if (state.phase === 'loading' || disciplineCatalog.state.phase === 'loading') {
    return <p className="members-page__notice" role="status">Cargando categorías…</p>;
  }

  if (state.phase === 'error') {
    return (
      <div className="members-page__notice members-page__notice--error" role="alert">
        <p><strong>No se pudieron cargar las categorías.</strong> {state.message}</p>
        <button type="button" className="button button--secondary" onClick={reload}>Reintentar</button>
      </div>
    );
  }

  if (disciplineCatalog.state.phase === 'error') {
    return (
      <div className="members-page__notice members-page__notice--error" role="alert">
        <p><strong>No se pudieron cargar las disciplinas.</strong> {disciplineCatalog.state.message}</p>
        <button type="button" className="button button--secondary" onClick={disciplineCatalog.retry}>Reintentar</button>
      </div>
    );
  }

  const disciplines = catalogDisciplines(disciplineCatalog);
  const { categories } = state;
  const shown = byDiscipline(categories.filter((category) => filter === 'all' || category.status === filter), disciplines);
  const editing = dialog.name === 'edit' ? dialog.category : undefined;
  const others = editing ? categories.filter(({ id }) => id !== editing.id) : categories;
  const withoutDiscipline = categories.filter(({ status, disciplineId }) => status === 'active' && disciplineId === undefined).length;
  // The server refuses it too; said here in the secretary's words before they try.
  const inTheWay = dialog.name === 'reactivate' ? overlappingCategory(dialog.category, categories) : undefined;
  return (
    <div className="categories-view">
      <div className="members-toolbar">
        <div className="form-field">
          <label htmlFor="categories-filter" className="form-field__label">Estado</label>
          <select
            id="categories-filter"
            value={filter}
            onChange={(event) => setFilter(event.target.value as CategoryStatusFilter)}
          >
            {FILTERS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        {canWrite ? (
          <button type="button" className="button button--primary" onClick={() => open({ name: 'create' })}>
            Nueva categoría
          </button>
        ) : null}
      </div>

      {withoutDiscipline > 0 ? (
        <p className="member-form__hint categories-view__hint">
          {withoutDiscipline === 1 ? 'Hay una categoría activa sin disciplina: no se ofrece' : `Hay ${withoutDiscipline} categorías activas sin disciplina: no se ofrecen`} al dar de alta un socio.
        </p>
      ) : null}

      {shown.length === 0 ? (
        <p className="members-page__notice" role="status">
          {filter === 'all'
            ? 'Todavía no hay categorías cargadas. Creá las de cada disciplina: hasta entonces los socios quedan sin categoría.'
            : 'No hay categorías con ese estado.'}
        </p>
      ) : (
        <CategoriesTable
          categories={shown}
          disciplines={disciplines}
          canWrite={canWrite}
          onEdit={(category) => open({ name: 'edit', category })}
          onDeactivate={(category) => open({ name: 'deactivate', category })}
          onReactivate={(category) => open({ name: 'reactivate', category })}
        />
      )}

      {dialog.name === 'create' || dialog.name === 'edit' ? (
        <CategoryForm
          mode={dialog.name}
          initialValues={editing ? categoryToFormValues(editing) : emptyCategoryForm(nextSortOrder(categories))}
          disciplines={disciplines.filter(({ id, status }) => status === 'active' || id === editing?.disciplineId)}
          others={others}
          status={editing?.status}
          saving={saving}
          fieldErrors={fieldErrors}
          submitError={submitError}
          onSubmit={save}
          onCancel={close}
        />
      ) : null}

      {dialog.name === 'deactivate' || dialog.name === 'reactivate' ? (
        <CategoryStatusDialog
          action={dialog.name}
          categoryName={dialog.category.name}
          saving={saving}
          blocked={inTheWay ? `Sus edades se repiten con ${inTheWay.name} (${rangeLabel(inTheWay)}), que está activa en la misma disciplina.` : undefined}
          error={submitError ?? (fieldErrors ? Object.values(fieldErrors)[0] : undefined)}
          onConfirm={() => run(() => (dialog.name === 'deactivate' ? deactivateCategory(dialog.category.id) : reactivateCategory(dialog.category.id)))}
          onCancel={close}
        />
      ) : null}
    </div>
  );
}

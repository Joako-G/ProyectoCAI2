import { useState } from 'react';
import type { FieldErrors } from '../../members/utils/member-validation';
import { ApiError, createCategory, deactivateCategory, reactivateCategory, updateCategory } from '../services/categories-api';
import type { Category, CategoryInput, CategoryStatusFilter } from '../types/category';
import { describeError, useCategoriesList } from '../hooks/useCategoriesList';
import { nextSortOrder } from '../utils/category-labels';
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

/**
 * The club's member categories (name and age range), which the basketball federation changes on its own
 * schedule. This is the only place they are defined: the member form offers whatever is active here.
 */
export function CategoriesView({ canWrite }: { canWrite: boolean }) {
  const [filter, setFilter] = useState<CategoryStatusFilter>('all');
  const { state, reload } = useCategoriesList(filter);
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

  if (state.phase === 'loading') {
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

  const { categories } = state;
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

      {categories.length === 0 ? (
        <p className="members-page__notice" role="status">
          {filter === 'all'
            ? 'Todavía no hay categorías cargadas. Creá las que mandó la federación: sin categorías no se puede dar de alta un socio.'
            : 'No hay categorías con ese estado.'}
        </p>
      ) : (
        <CategoriesTable
          categories={categories}
          canWrite={canWrite}
          onEdit={(category) => open({ name: 'edit', category })}
          onDeactivate={(category) => open({ name: 'deactivate', category })}
          onReactivate={(category) => open({ name: 'reactivate', category })}
        />
      )}

      {dialog.name === 'create' || dialog.name === 'edit' ? (
        <CategoryForm
          mode={dialog.name}
          initialValues={dialog.name === 'edit' ? categoryToFormValues(dialog.category) : emptyCategoryForm(nextSortOrder(categories))}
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
          error={submitError ?? (fieldErrors ? Object.values(fieldErrors)[0] : undefined)}
          onConfirm={() => run(() => (dialog.name === 'deactivate' ? deactivateCategory(dialog.category.id) : reactivateCategory(dialog.category.id)))}
          onCancel={close}
        />
      ) : null}
    </div>
  );
}

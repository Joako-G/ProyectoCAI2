import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildDiscipline } from '../../disciplines/test/fixtures';
import { jsonResponse } from '../../members/test/fixtures';
import { buildCategory } from '../test/fixtures';
import { CategoriesView } from './CategoriesView';

// Answers the categories API in order; the discipline catalog is answered apart, so it never takes a turn.
const fetchMock = vi.fn<typeof fetch>();
const disciplines = [
  buildDiscipline(),
  buildDiscipline({ id: 'disc-2', name: 'Vóley' }),
  buildDiscipline({ id: 'disc-3', name: 'Judo', status: 'inactive' }),
];

const u13 = buildCategory();
const mayores = buildCategory({ id: 'cat-2', name: 'Mayores', minAge: 18, maxAge: undefined, sortOrder: 1 });
const cadete = buildCategory({ id: 'cat-3', name: 'Cadete', minAge: 13, maxAge: 17, sortOrder: 2, status: 'inactive' });

function requests() {
  return fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`);
}

function bodyOf(call: number): unknown {
  return JSON.parse(String(fetchMock.mock.calls[call]![1]!.body));
}

beforeEach(() => {
  vi.stubGlobal('fetch', (url: RequestInfo | URL, init?: RequestInit) =>
    String(url).startsWith('/api/disciplines') ? Promise.resolve(jsonResponse(disciplines)) : fetchMock(url, init));
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe('CategoriesView list', () => {
  it('shows a loading state, then the name, the range and the status of each category', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([u13, mayores, cadete]));
    render(<CategoriesView canWrite />);

    expect(screen.getByRole('status')).toHaveTextContent('Cargando categorías');

    const table = await screen.findByRole('table', { name: 'Listado de categorías' });
    const rows = within(table).getAllByRole('row');
    expect(within(rows[1]).getByText('U13')).toBeInTheDocument();
    expect(within(rows[1]).getByText('de 12 a 13 años')).toBeInTheDocument();
    expect(within(rows[2]).getByText('desde 18 años')).toBeInTheDocument();
    expect(within(rows[3]).getByText('Inactiva')).toBeInTheDocument();
  });

  it('asks for every category, retired ones included, so one can be reactivated', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([u13]));
    render(<CategoriesView canWrite />);

    await screen.findByRole('table');
    expect(requests()).toEqual(['GET /api/member-categories']);
  });

  it('filters by status when the secretary picks one', async () => {
    fetchMock.mockResolvedValue(jsonResponse([u13, cadete]));
    render(<CategoriesView canWrite />);
    await screen.findByRole('table');

    await userEvent.selectOptions(screen.getByLabelText('Estado'), 'inactive');

    expect(screen.getByText('Cadete')).toBeInTheDocument();
    expect(screen.queryByText('U13')).not.toBeInTheDocument();
    // The whole list is already loaded: a new category is compared with all of them, whatever the filter shows.
    expect(requests()).toEqual(['GET /api/member-categories']);
  });

  it('groups the categories by discipline and leaves the ones with none last, saying they are not offered', async () => {
    const becados = buildCategory({ id: 'cat-5', name: 'Becados', disciplineId: undefined, sortOrder: 0 });
    const primera = buildCategory({ id: 'cat-6', name: 'Primera', disciplineId: undefined, sortOrder: 1 });
    const sub14 = buildCategory({ id: 'cat-4', name: 'Sub 14', disciplineId: 'disc-2', sortOrder: 0 });
    fetchMock.mockResolvedValueOnce(jsonResponse([becados, primera, sub14, u13, mayores]));
    render(<CategoriesView canWrite />);

    const table = await screen.findByRole('table');
    const cells = within(table).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell').slice(0, 2).map((cell) => cell.textContent));
    expect(cells).toEqual([['U13', 'Básquet'], ['Mayores', 'Básquet'], ['Sub 14', 'Vóley'], ['Becados', 'Sin disciplina'], ['Primera', 'Sin disciplina']]);
    expect(screen.getByText(/Hay 2 categorías activas sin disciplina: no se ofrecen/)).toBeInTheDocument();
  });

  it('tells the secretary to load the federation categories while the table is empty', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([]));
    render(<CategoriesView canWrite />);

    expect(await screen.findByText(/Todavía no hay categorías cargadas/)).toBeInTheDocument();
    expect(screen.getByText(/los socios quedan sin categoría/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('offers no actions to someone who may only read the configuration', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([u13]));
    render(<CategoriesView canWrite={false} />);

    await screen.findByRole('table');
    expect(screen.queryByRole('button', { name: 'Nueva categoría' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar U13' })).not.toBeInTheDocument();
  });

  it('offers to retry when the list fails', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(jsonResponse([u13]));
    render(<CategoriesView canWrite />);

    await userEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('table')).toBeInTheDocument();
  });
});

describe('CategoriesView writes', () => {
  it('creates a category and re-reads the list, so the screen shows what the server stored', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse([u13]))
      .mockResolvedValueOnce(jsonResponse(mayores))
      .mockResolvedValueOnce(jsonResponse([u13, mayores]));
    render(<CategoriesView canWrite />);
    await screen.findByRole('table');

    await userEvent.click(screen.getByRole('button', { name: 'Nueva categoría' }));
    // An inactive discipline cannot be given a category, so it is not offered.
    expect(screen.queryByRole('radio', { name: /Judo/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Básquet' }));
    await userEvent.type(screen.getByLabelText('Nombre'), 'Mayores');
    await userEvent.type(screen.getByLabelText('Edad mínima'), '18');
    await userEvent.click(screen.getByRole('button', { name: 'Crear categoría' }));

    await waitFor(() => expect(requests()).toContain('POST /api/member-categories'));
    // An empty maximum travels as null, the open-ended category, never as 0.
    expect(bodyOf(1)).toEqual({ disciplineId: 'disc-1', name: 'Mayores', minAge: 18, maxAge: null, sortOrder: 1 });
    await waitFor(() => expect(requests().filter((call) => call.startsWith('GET')).length).toBe(2));
  });

  it('keeps the form open and shows the field error the backend reported', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse([u13]))
      .mockResolvedValueOnce(jsonResponse({ error: 'validation_error', message: 'Datos inválidos', fieldErrors: { name: 'Ya existe una categoría con ese nombre.' } }, 400));
    render(<CategoriesView canWrite />);
    await screen.findByRole('table');

    await userEvent.click(screen.getByRole('button', { name: 'Nueva categoría' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Vóley' }));
    await userEvent.type(screen.getByLabelText('Nombre'), 'U13');
    await userEvent.type(screen.getByLabelText('Edad mínima'), '12');
    await userEvent.click(screen.getByRole('button', { name: 'Crear categoría' }));

    expect(await screen.findByText('Ya existe una categoría con ese nombre.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Crear categoría' })).toBeInTheDocument();
  });

  it('does not send a range the secretary typed backwards', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([u13]));
    render(<CategoriesView canWrite />);
    await screen.findByRole('table');

    await userEvent.click(screen.getByRole('button', { name: 'Nueva categoría' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Básquet' }));
    await userEvent.type(screen.getByLabelText('Nombre'), 'U15');
    await userEvent.type(screen.getByLabelText('Edad mínima'), '15');
    await userEvent.type(screen.getByLabelText('Edad máxima'), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Crear categoría' }));

    expect(await screen.findByText('La edad máxima no puede ser menor que la mínima.')).toBeInTheDocument();
    expect(requests().filter((call) => call.startsWith('POST'))).toEqual([]);
  });

  it('does not send a category without a discipline, nor one that repeats an age of the same discipline', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([u13]));
    render(<CategoriesView canWrite />);
    await screen.findByRole('table');

    await userEvent.click(screen.getByRole('button', { name: 'Nueva categoría' }));
    await userEvent.type(screen.getByLabelText('Nombre'), 'U15');
    await userEvent.type(screen.getByLabelText('Edad mínima'), '13');
    await userEvent.type(screen.getByLabelText('Edad máxima'), '15');
    await userEvent.click(screen.getByRole('button', { name: 'Crear categoría' }));
    expect(screen.getByRole('radio', { name: 'Básquet' })).toHaveAccessibleDescription('Elegí a qué disciplina pertenece.');

    await userEvent.click(screen.getByRole('radio', { name: 'Básquet' }));
    await userEvent.click(screen.getByRole('button', { name: 'Crear categoría' }));
    expect(screen.getByLabelText('Edad mínima')).toHaveAccessibleDescription('Estas edades se repiten con U13 (de 12 a 13 años), de la misma disciplina.');
    expect(requests()).toEqual(['GET /api/member-categories']);
  });

  it('gives a discipline to a category that had none', async () => {
    const becados = buildCategory({ name: 'Becados', disciplineId: undefined });
    fetchMock.mockResolvedValueOnce(jsonResponse([becados])).mockResolvedValueOnce(jsonResponse(becados)).mockResolvedValueOnce(jsonResponse([becados]));
    render(<CategoriesView canWrite />);
    await screen.findByRole('table');

    await userEvent.click(screen.getByRole('button', { name: 'Editar Becados' }));
    for (const radio of screen.getAllByRole('radio')) expect(radio).not.toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: 'Vóley' }));
    await userEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => expect(requests()).toContain('PUT /api/member-categories/cat-1'));
    expect(bodyOf(1)).toMatchObject({ disciplineId: 'disc-2', name: 'Becados' });
  });

  it('does not bring back a category whose ages another active one has, and says which', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([u13, cadete]));
    render(<CategoriesView canWrite />);
    await screen.findByRole('table');

    await userEvent.click(screen.getByRole('button', { name: 'Reactivar Cadete' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Sus edades se repiten con U13 (de 12 a 13 años)');
    expect(screen.getByRole('button', { name: 'Confirmar reactivación' })).toBeDisabled();
  });

  it('edits a category with its stored values already in the form', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse([u13]))
      .mockResolvedValueOnce(jsonResponse({ ...u13, maxAge: 14 }))
      .mockResolvedValueOnce(jsonResponse([{ ...u13, maxAge: 14 }]));
    render(<CategoriesView canWrite />);
    await screen.findByRole('table');

    await userEvent.click(screen.getByRole('button', { name: 'Editar U13' }));
    expect(screen.getByRole('radio', { name: 'Básquet' })).toBeChecked();
    expect(screen.getByLabelText('Nombre')).toHaveValue('U13');
    await userEvent.clear(screen.getByLabelText('Edad máxima'));
    await userEvent.type(screen.getByLabelText('Edad máxima'), '14');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => expect(requests()).toContain('PUT /api/member-categories/cat-1'));
    expect(bodyOf(1)).toEqual({ disciplineId: 'disc-1', name: 'U13', minAge: 12, maxAge: 14, sortOrder: 0 });
  });

  it('says the members keep the category before retiring it', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse([u13]))
      .mockResolvedValueOnce(jsonResponse({ ...u13, status: 'inactive' }))
      .mockResolvedValueOnce(jsonResponse([{ ...u13, status: 'inactive' }]));
    render(<CategoriesView canWrite />);
    await screen.findByRole('table');

    await userEvent.click(screen.getByRole('button', { name: 'Dar de baja U13' }));
    expect(screen.getByText(/los socios que la tienen la conservan/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar baja' }));

    await waitFor(() => expect(requests()).toContain('POST /api/member-categories/cat-1/deactivate'));
  });

  it('reactivates a retired category', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse([cadete]))
      .mockResolvedValueOnce(jsonResponse({ ...cadete, status: 'active' }))
      .mockResolvedValueOnce(jsonResponse([{ ...cadete, status: 'active' }]));
    render(<CategoriesView canWrite />);
    await screen.findByRole('table');

    await userEvent.click(screen.getByRole('button', { name: 'Reactivar Cadete' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar reactivación' }));

    await waitFor(() => expect(requests()).toContain('POST /api/member-categories/cat-3/reactivate'));
  });
});

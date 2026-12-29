import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { retiredClubCategories } from '../../categories/test/fixtures';
import { buildDiscipline } from '../../disciplines/test/fixtures';
import type { Discipline } from '../../disciplines/types/discipline';
import { buildMember, jsonResponse } from '../test/fixtures';
import type { Member } from '../types/member';
import { MembersView } from './MembersView';

const TODAY = '2026-10-05';
const fetchMock = vi.fn<typeof fetch>();

interface Call {
  method: string;
  url: string;
  body?: unknown;
}

let members: Member[];
let disciplines: Discipline[];
let calls: Call[];
/** Overrides for a `METHOD /path` key; return `undefined` to fall through to the default fake API. */
let overrides: Record<string, () => Response | Promise<Response>>;

function key(call: Call) {
  return `${call.method} ${call.url}`;
}

beforeEach(() => {
  disciplines = [
    buildDiscipline(),
    buildDiscipline({ id: 'disc-2', name: 'Vóley', status: 'inactive' }),
    buildDiscipline({ id: 'disc-3', name: 'Fútbol' }),
  ];
  members = [
    buildMember(),
    buildMember({
      id: 'member-2',
      memberNumber: '0002',
      firstName: 'Ana',
      lastName: 'Álvarez',
      dni: '30222222',
      disciplineIds: ['disc-3', 'disc-2'],
    }),
  ];
  calls = [];
  overrides = {};
  fetchMock.mockImplementation(async (input, init) => {
    const call: Call = {
      method: init?.method ?? 'GET',
      url: String(input),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    const override = overrides[key(call)];
    if (override) return override();

    if (key(call) === 'GET /api/disciplines') return jsonResponse(disciplines);
    if (key(call) === 'GET /api/member-categories') return jsonResponse(retiredClubCategories);
    if (key(call).startsWith('GET /api/members?') || key(call) === 'GET /api/members') {
      const disciplineId = new URL(call.url, 'http://club.test').searchParams.get('disciplineId');
      return jsonResponse(
        disciplineId ? members.filter((member) => member.disciplineIds.includes(disciplineId)) : members,
      );
    }
    const byId = /^\/api\/members\/([^/]+)(\/\w+)?$/.exec(call.url);
    const member = members.find((candidate) => candidate.id === byId?.[1]);
    if (!member) return jsonResponse({ error: 'not_found', message: 'Member not found' }, 404);
    if (call.method === 'GET') return jsonResponse(member);
    if (call.method === 'PUT') return jsonResponse(Object.assign(member, call.body));
    if (byId?.[2] === '/deactivate') {
      return jsonResponse(
        Object.assign(member, {
          status: 'inactive',
          deactivation: { date: TODAY, reason: (call.body as { reason: string }).reason },
        }),
      );
    }
    if (byId?.[2] === '/reactivate') {
      member.status = 'active';
      delete member.deactivation;
      return jsonResponse(member);
    }
    return jsonResponse({ error: 'not_found', message: 'Route not found' }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

function renderView() {
  const user = userEvent.setup({ delay: null });
  render(<MembersView today={TODAY} canWrite />);
  return user;
}

function listCalls() {
  return calls.filter((call) => call.method === 'GET' && call.url.startsWith('/api/members?') || call.url === '/api/members' && call.method === 'GET');
}

async function fillCreateForm(user: ReturnType<typeof userEvent.setup>, { discipline = true, consent = true } = {}) {
  await user.type(await screen.findByLabelText('Nombre'), 'Valentina');
  await user.type(screen.getByLabelText('Apellido'), 'Ferreyra');
  await user.type(screen.getByLabelText('DNI'), '39884120');
  await user.type(screen.getByLabelText('Fecha de nacimiento (opcional)'), '1999-05-20');
  await user.selectOptions(screen.getByLabelText('Categoría'), 'Mayor');
  await user.type(screen.getByLabelText('WhatsApp'), '3814903321');
  if (discipline) await user.click(screen.getByRole('checkbox', { name: 'Básquet' }));
  // Registering a member needs its consent (RNF-09): here, a signed paper dated today.
  if (consent) await user.click(screen.getByRole('radio', { name: 'Consentimiento en papel' }));
}

describe('MembersView navigation', () => {
  it('starts on the list', async () => {
    renderView();

    expect(await screen.findByRole('table', { name: 'Listado de socios' })).toBeInTheDocument();
  });

  it('opens a member detail from the list and returns with a fresh list', async () => {
    const user = renderView();
    await screen.findByText('Ana Álvarez');

    await user.click(screen.getByRole('button', { name: 'Ana Álvarez' }));

    expect(await screen.findByRole('heading', { level: 2, name: 'Ana Álvarez' })).toBeInTheDocument();
    expect(calls.map(key)).toContain('GET /api/members/member-2');

    await user.click(screen.getByRole('button', { name: 'Volver al listado' }));

    expect(await screen.findByRole('table', { name: 'Listado de socios' })).toBeInTheDocument();
    expect(listCalls()).toHaveLength(2);
  });

  it('fetches the discipline catalog once for the whole view', async () => {
    const user = renderView();
    await screen.findByText('Ana Álvarez');
    await user.click(screen.getByRole('button', { name: 'Ana Álvarez' }));
    await screen.findByRole('heading', { level: 2, name: 'Ana Álvarez' });
    await user.click(screen.getByRole('button', { name: 'Editar' }));
    await screen.findByRole('checkbox', { name: 'Fútbol' });
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    await user.click(await screen.findByRole('button', { name: 'Volver al listado' }));
    await screen.findByRole('table', { name: 'Listado de socios' });

    expect(calls.filter((call) => call.url === '/api/disciplines')).toHaveLength(1);
  });

  it('shows a detail error with retry and a way back when the member cannot be loaded', async () => {
    overrides['GET /api/members/member-2'] = () =>
      jsonResponse({ error: 'not_found', message: 'Member not found' }, 404);
    const user = renderView();
    await screen.findByText('Ana Álvarez');

    await user.click(screen.getByRole('button', { name: 'Ana Álvarez' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No se pudo cargar el socio');
    expect(alert).toHaveTextContent('Member not found');
    await user.click(screen.getByRole('button', { name: 'Volver al listado' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
  });
});

describe('MembersView disciplines in list and detail', () => {
  it('shows the discipline names per row', async () => {
    renderView();

    expect(await screen.findByRole('cell', { name: 'Básquet' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Fútbol, Vóley' })).toBeInTheDocument();
  });

  it('filters the list by discipline and back to all', async () => {
    const user = renderView();
    await screen.findByText('Lucía Ríos');
    await screen.findByRole('option', { name: 'Fútbol' });
    const select = screen.getByRole('combobox', { name: 'Filtrar por disciplina' });

    await user.selectOptions(select, 'disc-3');

    await waitFor(() => expect(screen.queryByText('Lucía Ríos')).not.toBeInTheDocument());
    expect(screen.getByText('Ana Álvarez')).toBeInTheDocument();
    expect(listCalls().at(-1)?.url).toBe('/api/members?disciplineId=disc-3');

    await user.selectOptions(select, 'Todas las disciplinas');
    expect(await screen.findByText('Lucía Ríos')).toBeInTheDocument();
  });

  it('shows the discipline names in the detail', async () => {
    const user = renderView();
    await screen.findByText('Ana Álvarez');

    await user.click(screen.getByRole('button', { name: 'Ana Álvarez' }));

    const fact = (await screen.findByText('Disciplinas')).nextElementSibling;
    expect(fact).toHaveTextContent('Fútbol, Vóley');
  });
});

describe('MembersView list filters across navigation', () => {
  it('keeps search, status and discipline after opening a detail and coming back', async () => {
    const user = renderView();
    await screen.findByText('Ana Álvarez');
    await screen.findByRole('option', { name: 'Fútbol' });
    await user.click(screen.getByRole('radio', { name: 'Activos' }));
    await user.type(screen.getByRole('searchbox', { name: /Buscar socio/ }), 'alvarez{Enter}');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filtrar por disciplina' }), 'disc-3');
    await screen.findByText('Ana Álvarez');

    await user.click(screen.getByRole('button', { name: 'Ana Álvarez' }));
    await screen.findByRole('heading', { level: 2, name: 'Ana Álvarez' });
    await user.click(screen.getByRole('button', { name: 'Volver al listado' }));

    await screen.findByRole('table', { name: 'Listado de socios' });
    expect(screen.getByRole('radio', { name: 'Activos' })).toBeChecked();
    expect(screen.getByRole('searchbox', { name: /Buscar socio/ })).toHaveValue('alvarez');
    expect(screen.getByRole('combobox', { name: 'Filtrar por disciplina' })).toHaveValue('disc-3');
    expect(listCalls().at(-1)?.url).toBe('/api/members?search=alvarez&status=active&disciplineId=disc-3');
  });

  it('keeps the filters after leaving the creation form', async () => {
    const user = renderView();
    await screen.findByText('Ana Álvarez');
    await user.click(screen.getByRole('radio', { name: 'Inactivos' }));
    await waitFor(() => expect(listCalls().at(-1)?.url).toBe('/api/members?status=inactive'));

    await user.click(screen.getByRole('button', { name: 'Alta de socio' }));
    await user.click(await screen.findByRole('button', { name: 'Cancelar' }));

    await screen.findByRole('table', { name: 'Listado de socios' });
    expect(screen.getByRole('radio', { name: 'Inactivos' })).toBeChecked();
    expect(listCalls().at(-1)?.url).toBe('/api/members?status=inactive');
  });
});

describe('MembersView discipline catalog failure', () => {
  let failing: boolean;

  beforeEach(() => {
    failing = true;
    overrides['GET /api/disciplines'] = () =>
      failing ? jsonResponse({ error: 'internal_error', message: 'Catalog down' }, 500) : jsonResponse(disciplines);
  });

  it('warns in the list, still shows the members, disables the filter and recovers on retry', async () => {
    const user = renderView();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No se pudieron cargar las disciplinas');
    expect(alert).toHaveTextContent('Catalog down');
    expect(await screen.findByText('Ana Álvarez')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Filtrar por disciplina' })).toBeDisabled();

    failing = false;
    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('cell', { name: 'Fútbol, Vóley' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Filtrar por disciplina' })).toBeEnabled();
  });

  it('warns in the detail with a retry that resolves the names', async () => {
    const user = renderView();
    await screen.findByText('Ana Álvarez');
    await user.click(screen.getByRole('button', { name: 'Ana Álvarez' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No se pudieron cargar las disciplinas');
    expect(screen.getByRole('heading', { level: 2, name: 'Ana Álvarez' })).toBeInTheDocument();

    failing = false;
    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect((await screen.findByText('Disciplinas')).nextElementSibling).toHaveTextContent('Fútbol, Vóley');
  });
});


describe('MembersView create with a composed screen', () => {
  it('shows the screen it is given instead of the plain form, and opens the saved member from it', async () => {
    const user = userEvent.setup({ delay: null });
    render(
      <MembersView
        today={TODAY}
        canWrite
        renderCreate={({ onSaved, onCancel }) => (
          <div>
            <p>Alta compuesta</p>
            <button type="button" onClick={() => onSaved(buildMember({ id: 'member-1' }))}>Guardado</button>
            <button type="button" onClick={onCancel}>Cancelar alta</button>
          </div>
        )}
      />,
    );
    await screen.findByText('Ana Álvarez');

    await user.click(screen.getByRole('button', { name: 'Alta de socio' }));
    expect(screen.getByText('Alta compuesta')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Crear socio' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancelar alta' }));
    expect(await screen.findByText('Ana Álvarez')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Alta de socio' }));
    await user.click(screen.getByRole('button', { name: 'Guardado' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Lucía Ríos' })).toBeInTheDocument();
  });
});

describe('MembersView create', () => {
  it('creates a member and shows its detail', async () => {
    const created = buildMember({ id: 'member-9', memberNumber: '0009', firstName: 'Valentina', lastName: 'Ferreyra', dni: '39884120' });
    overrides['POST /api/members'] = () => {
      members.push(created);
      return jsonResponse(created, 201);
    };
    const user = renderView();
    await screen.findByText('Ana Álvarez');

    await user.click(screen.getByRole('button', { name: 'Alta de socio' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Alta de socio' })).toBeInTheDocument();
    await fillCreateForm(user);
    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    expect(await screen.findByRole('heading', { level: 2, name: 'Valentina Ferreyra' })).toBeInTheDocument();
    const post = calls.find((call) => call.method === 'POST');
    expect(post?.body).toMatchObject({
      firstName: 'Valentina',
      dni: '39884120',
      memberSince: TODAY,
      disciplineIds: ['disc-1'],
      consent: { form: 'paper', givenOn: TODAY },
    });
  });

  it('blocks the submit without a consent and shows it in Spanish', async () => {
    const user = renderView();
    await screen.findByText('Ana Álvarez');
    await user.click(screen.getByRole('button', { name: 'Alta de socio' }));
    await fillCreateForm(user, { consent: false });

    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    expect(calls.some((call) => call.method === 'POST')).toBe(false);
    expect(screen.getByText('Elegí cómo se dio el consentimiento.')).toBeInTheDocument();
  });

  it('sends several chosen disciplines and never offers an inactive one', async () => {
    const user = renderView();
    await screen.findByText('Ana Álvarez');
    await user.click(screen.getByRole('button', { name: 'Alta de socio' }));
    await fillCreateForm(user);
    await user.click(screen.getByRole('checkbox', { name: 'Fútbol' }));
    expect(screen.queryByRole('checkbox', { name: /Vóley/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));
    expect(calls.find((call) => call.method === 'POST')?.body).toMatchObject({ disciplineIds: ['disc-1', 'disc-3'] });
  });

  it('blocks the submit without a discipline and shows it on the field', async () => {
    const user = renderView();
    await screen.findByText('Ana Álvarez');
    await user.click(screen.getByRole('button', { name: 'Alta de socio' }));
    await fillCreateForm(user, { discipline: false });

    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    expect(calls.some((call) => call.method === 'POST')).toBe(false);
    expect(screen.getByRole('checkbox', { name: 'Básquet' })).toHaveAccessibleDescription(
      'Elegí al menos una disciplina.',
    );
    expect(screen.getByRole('checkbox', { name: 'Básquet' })).toHaveFocus();
  });

  it('shows the backend disciplineIds error on the field', async () => {
    overrides['POST /api/members'] = () =>
      jsonResponse(
        { error: 'validation_error', message: 'Validation failed', fieldErrors: { disciplineIds: 'Unknown discipline: disc-1' } },
        400,
      );
    const user = renderView();
    await screen.findByText('Ana Álvarez');
    await user.click(screen.getByRole('button', { name: 'Alta de socio' }));
    await fillCreateForm(user);

    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    await waitFor(() =>
      expect(screen.getByRole('checkbox', { name: 'Básquet' })).toHaveAccessibleDescription('Unknown discipline: disc-1'),
    );
  });

  it('shows the catalog loading error in the form, blocks it and recovers on retry', async () => {
    let failing = true;
    overrides['GET /api/disciplines'] = () =>
      failing
        ? jsonResponse({ error: 'internal_error', message: 'Catalog down' }, 500)
        : jsonResponse(disciplines);
    const user = renderView();
    await screen.findByText('Ana Álvarez');

    await user.click(screen.getByRole('button', { name: 'Alta de socio' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No se pudieron cargar las disciplinas');
    expect(alert).toHaveTextContent('Catalog down');
    expect(screen.queryByRole('button', { name: 'Crear socio' })).not.toBeInTheDocument();

    failing = false;
    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('button', { name: 'Crear socio' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Básquet' })).toBeInTheDocument();
  });

  it('can leave the form when the catalog cannot be loaded', async () => {
    overrides['GET /api/disciplines'] = () => jsonResponse({ error: 'internal_error', message: 'Catalog down' }, 500);
    const user = renderView();
    await screen.findByText('Ana Álvarez');
    await user.click(screen.getByRole('button', { name: 'Alta de socio' }));

    await user.click(await screen.findByRole('button', { name: 'Volver' }));

    expect(await screen.findByRole('table', { name: 'Listado de socios' })).toBeInTheDocument();
  });

  it('does not call the API while the form is invalid', async () => {
    const user = renderView();
    await screen.findByText('Ana Álvarez');

    await user.click(screen.getByRole('button', { name: 'Alta de socio' }));
    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    expect(calls.some((call) => call.method === 'POST')).toBe(false);
    expect(screen.getByLabelText('Nombre')).toBeInvalid();
  });

  it('disables the submit button while the request is in flight', async () => {
    let finish!: (response: Response) => void;
    overrides['POST /api/members'] = () => new Promise<Response>((resolve) => (finish = resolve));
    const user = renderView();
    await screen.findByText('Ana Álvarez');
    await user.click(screen.getByRole('button', { name: 'Alta de socio' }));
    await fillCreateForm(user);

    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    expect(screen.getByRole('button', { name: 'Guardando…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    const created = buildMember({ id: 'member-9', firstName: 'Valentina', lastName: 'Ferreyra' });
    members.push(created);
    finish(jsonResponse(created, 201));
    expect(await screen.findByRole('heading', { level: 2, name: 'Valentina Ferreyra' })).toBeInTheDocument();
  });

  it('shows a duplicate DNI (409) on the DNI field and keeps the form', async () => {
    overrides['POST /api/members'] = () =>
      jsonResponse({ error: 'conflict', message: 'A member with this DNI already exists' }, 409);
    const user = renderView();
    await screen.findByText('Ana Álvarez');
    await user.click(screen.getByRole('button', { name: 'Alta de socio' }));
    await fillCreateForm(user);

    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe un socio con ese DNI');
    await waitFor(() =>
      expect(screen.getByLabelText('DNI')).toHaveAccessibleDescription('Ya existe un socio con ese DNI.'),
    );
    await waitFor(() => expect(screen.getByLabelText('DNI')).toHaveFocus());
    expect(screen.getByLabelText('Nombre')).toHaveValue('Valentina');
    expect(screen.getByRole('button', { name: 'Crear socio' })).toBeEnabled();
  });

  it('maps backend fieldErrors (400) onto the fields', async () => {
    overrides['POST /api/members'] = () =>
      jsonResponse(
        { error: 'validation_error', message: 'Validation failed', fieldErrors: { whatsapp: 'WhatsApp must have exactly 10 digits (area code + number, without 0, 15 or +54)' } },
        400,
      );
    const user = renderView();
    await screen.findByText('Ana Álvarez');
    await user.click(screen.getByRole('button', { name: 'Alta de socio' }));
    await fillCreateForm(user);

    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    await waitFor(() =>
      expect(screen.getByLabelText('WhatsApp')).toHaveAccessibleDescription('WhatsApp must have exactly 10 digits (area code + number, without 0, 15 or +54)'),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Revisá los datos ingresados');
  });

  it('shows a connection error when the network fails', async () => {
    overrides['POST /api/members'] = () => Promise.reject(new TypeError('Failed to fetch'));
    const user = renderView();
    await screen.findByText('Ana Álvarez');
    await user.click(screen.getByRole('button', { name: 'Alta de socio' }));
    await fillCreateForm(user);

    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo conectar con el servidor');
  });

  it('cancels back to the list', async () => {
    const user = renderView();
    await screen.findByText('Ana Álvarez');
    await user.click(screen.getByRole('button', { name: 'Alta de socio' }));

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(await screen.findByRole('table', { name: 'Listado de socios' })).toBeInTheDocument();
  });
});

describe('MembersView edit', () => {
  it('edits a member through a prefilled form and returns to the updated detail', async () => {
    const user = renderView();
    await screen.findByText('Ana Álvarez');
    await user.click(screen.getByRole('button', { name: 'Ana Álvarez' }));
    await screen.findByRole('heading', { level: 2, name: 'Ana Álvarez' });

    await user.click(screen.getByRole('button', { name: 'Editar' }));
    const firstName = await screen.findByLabelText('Nombre');
    expect(firstName).toHaveValue('Ana');
    await user.clear(firstName);
    await user.type(firstName, 'Ana María');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByRole('heading', { level: 2, name: 'Ana María Álvarez' })).toBeInTheDocument();
    const put = calls.find((call) => call.method === 'PUT');
    expect(put?.url).toBe('/api/members/member-2');
    expect(put?.body).toMatchObject({ firstName: 'Ana María', lastName: 'Álvarez', dni: '30222222' });
  });

  it('keeps an assigned inactive discipline checked and saves the selection', async () => {
    const user = renderView();
    await screen.findByText('Ana Álvarez');
    await user.click(screen.getByRole('button', { name: 'Ana Álvarez' }));
    await user.click(await screen.findByRole('button', { name: 'Editar' }));

    expect(await screen.findByRole('checkbox', { name: 'Vóley (inactiva)' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Fútbol' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Básquet' })).not.toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: 'Básquet' }));
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await screen.findByRole('heading', { level: 2, name: 'Ana Álvarez' });
    expect(calls.find((call) => call.method === 'PUT')?.body).toMatchObject({
      disciplineIds: ['disc-3', 'disc-2', 'disc-1'],
    });
  });

  it('opens a legacy member without disciplines with nothing checked and requires one', async () => {
    members[1] = buildMember({ id: 'member-2', firstName: 'Ana', lastName: 'Álvarez', disciplineIds: [] });
    const user = renderView();
    await screen.findByText('Ana Álvarez');
    await user.click(screen.getByRole('button', { name: 'Ana Álvarez' }));
    await user.click(await screen.findByRole('button', { name: 'Editar' }));
    await screen.findByRole('checkbox', { name: 'Básquet' });

    for (const checkbox of screen.getAllByRole('checkbox')) expect(checkbox).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(calls.some((call) => call.method === 'PUT')).toBe(false);
    expect(screen.getByRole('checkbox', { name: 'Básquet' })).toHaveAccessibleDescription(
      'Elegí al menos una disciplina.',
    );
  });

  it('cancels back to the detail', async () => {
    const user = renderView();
    await screen.findByText('Ana Álvarez');
    await user.click(screen.getByRole('button', { name: 'Ana Álvarez' }));
    await user.click(await screen.findByRole('button', { name: 'Editar' }));
    await screen.findByLabelText('Nombre');

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(await screen.findByRole('heading', { level: 2, name: 'Ana Álvarez' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dar de baja' })).toBeInTheDocument();
  });
});

describe('MembersView deactivate and reactivate', () => {
  async function openDetail(user: ReturnType<typeof userEvent.setup>, name: string) {
    await screen.findByText(name);
    await user.click(screen.getByRole('button', { name }));
    await screen.findByRole('heading', { level: 2, name });
  }

  it('deactivates with a reason and refreshes the detail', async () => {
    const user = renderView();
    await openDetail(user, 'Ana Álvarez');

    await user.click(screen.getByRole('button', { name: 'Dar de baja' }));
    const dialog = screen.getByRole('dialog', { name: 'Dar de baja a Ana Álvarez' });
    await user.type(within(dialog).getByLabelText('Motivo de la baja'), 'Se mudó');
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar baja' }));

    expect(await screen.findByText('Inactivo')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Motivo de la baja').nextElementSibling).toHaveTextContent('Se mudó');
    expect(screen.getByRole('button', { name: 'Reactivar' })).toBeInTheDocument();
    const post = calls.find((call) => call.url.endsWith('/deactivate'));
    expect(post?.body).toEqual({ reason: 'Se mudó' });
  });

  it('keeps the dialog open and shows the error when the deactivation fails', async () => {
    overrides['POST /api/members/member-2/deactivate'] = () =>
      jsonResponse({ error: 'internal_error', message: 'Unexpected failure' }, 500);
    const user = renderView();
    await openDetail(user, 'Ana Álvarez');

    await user.click(screen.getByRole('button', { name: 'Dar de baja' }));
    await user.type(screen.getByLabelText('Motivo de la baja'), 'Se mudó');
    await user.click(screen.getByRole('button', { name: 'Confirmar baja' }));

    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Unexpected failure');
    expect(within(dialog).getByRole('button', { name: 'Confirmar baja' })).toBeEnabled();
  });

  it('refreshes the detail and keeps the message when the deactivation conflicts', async () => {
    overrides['POST /api/members/member-2/deactivate'] = () => {
      Object.assign(members[1], { status: 'inactive', deactivation: { date: TODAY, reason: 'Otro usuario' } });
      return jsonResponse({ error: 'conflict', message: 'Member is already inactive' }, 409);
    };
    const user = renderView();
    await openDetail(user, 'Ana Álvarez');

    await user.click(screen.getByRole('button', { name: 'Dar de baja' }));
    await user.type(screen.getByLabelText('Motivo de la baja'), 'Se mudó');
    await user.click(screen.getByRole('button', { name: 'Confirmar baja' }));

    expect(await screen.findByRole('button', { name: 'Reactivar' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Member is already inactive');
    expect(screen.getByText('Motivo de la baja').nextElementSibling).toHaveTextContent('Otro usuario');
    expect(calls.filter((call) => call.method === 'GET' && call.url === '/api/members/member-2')).toHaveLength(2);
  });

  it('lands on the not-found state when the member disappeared during the action', async () => {
    overrides['POST /api/members/member-2/reactivate'] = () => {
      members.splice(1, 1);
      return jsonResponse({ error: 'not_found', message: 'Member not found' }, 404);
    };
    members[1] = buildMember({
      id: 'member-2',
      firstName: 'Ana',
      lastName: 'Álvarez',
      status: 'inactive',
      deactivation: { date: '2026-09-30', reason: 'Mudanza' },
    });
    const user = renderView();
    await openDetail(user, 'Ana Álvarez');

    await user.click(screen.getByRole('button', { name: 'Reactivar' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar reactivación' }));

    expect(await screen.findByText('No se pudo cargar el socio.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Member not found');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('moves focus to Reactivar after a successful deactivation', async () => {
    const user = renderView();
    await openDetail(user, 'Ana Álvarez');

    await user.click(screen.getByRole('button', { name: 'Dar de baja' }));
    await user.type(screen.getByLabelText('Motivo de la baja'), 'Se mudó');
    await user.click(screen.getByRole('button', { name: 'Confirmar baja' }));

    expect(await screen.findByRole('button', { name: 'Reactivar' })).toHaveFocus();
  });

  it('moves focus to Dar de baja after a successful reactivation', async () => {
    members[1] = buildMember({
      id: 'member-2',
      firstName: 'Ana',
      lastName: 'Álvarez',
      status: 'inactive',
      deactivation: { date: '2026-09-30', reason: 'Mudanza' },
    });
    const user = renderView();
    await openDetail(user, 'Ana Álvarez');

    await user.click(screen.getByRole('button', { name: 'Reactivar' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar reactivación' }));

    expect(await screen.findByRole('button', { name: 'Dar de baja' })).toHaveFocus();
  });

  it('cancelling the dialog leaves the member active and returns focus to the opener', async () => {
    const user = renderView();
    await openDetail(user, 'Ana Álvarez');
    const opener = screen.getByRole('button', { name: 'Dar de baja' });

    await user.click(opener);
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    expect(calls.some((call) => call.url.endsWith('/deactivate'))).toBe(false);
  });

  it('reactivates an inactive member after confirmation', async () => {
    members[1] = buildMember({
      id: 'member-2',
      firstName: 'Ana',
      lastName: 'Álvarez',
      status: 'inactive',
      deactivation: { date: '2026-09-30', reason: 'Mudanza' },
    });
    const user = renderView();
    await openDetail(user, 'Ana Álvarez');

    await user.click(screen.getByRole('button', { name: 'Reactivar' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar reactivación' }));

    expect(await screen.findByText('Activo')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.queryByText('Motivo de la baja')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dar de baja' })).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'POST' && call.url === '/api/members/member-2/reactivate')).toBe(true);
  });
});

describe('MembersView opened from another screen', () => {
  it('starts with the given search already applied, so one member is listed', async () => {
    members = members.slice(0, 1);
    render(<MembersView today={TODAY} canWrite initialSearch="0001" />);

    expect(await screen.findByText('Lucía Ríos')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: /Buscar socio/ })).toHaveValue('0001');
    expect(listCalls()[0]?.url).toBe('/api/members?search=0001');
  });
});

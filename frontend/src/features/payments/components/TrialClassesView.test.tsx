import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildDiscipline } from '../../disciplines/test/fixtures';
import { jsonResponse } from '../../members/test/fixtures';
import { buildTrialClass } from '../test/fixtures';
import { TrialClassesView } from './TrialClassesView';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type Handler = (init?: RequestInit) => Response | Promise<Response>;

const BASE = '/api/payments/trial-classes';
const priced = buildDiscipline({ id: 'disc-1', name: 'Básquet', trialClassPrice: 3000 });
const unpriced = buildDiscipline({ id: 'disc-2', name: 'Natación' });
const inactive = buildDiscipline({ id: 'disc-3', name: 'Judo', trialClassPrice: 2500, status: 'inactive' });

const older = buildTrialClass({ id: 'trial-1', receiptNumber: 9, date: '2026-10-20', firstName: 'Nora', lastName: 'Díaz' });
const newer = buildTrialClass({ id: 'trial-2', receiptNumber: 10, date: '2026-10-26', firstName: 'Pablo', lastName: 'Sosa', dni: '30111222', method: 'qr', amount: 3500 });
const annulment = { reason: 'Cobro duplicado', by: 'user-1', at: '2026-10-26T16:00:00.000Z' };

/** Routes every request by `METHOD url`; a request nobody expects fails the test loudly. */
function stubApi(overrides: Record<string, Handler> = {}, disciplines = [priced, unpriced, inactive]) {
  const routes: Record<string, Handler> = {
    'GET /api/disciplines': () => jsonResponse(disciplines),
    [`GET ${BASE}`]: () => jsonResponse([newer, older]),
    [`POST ${BASE}`]: () => jsonResponse(buildTrialClass({ id: 'trial-3', receiptNumber: 11 }), 201),
    ...overrides,
  };
  const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${String(url)}`;
    const handler = routes[key];
    if (!handler) throw new Error(`Unexpected request: ${key}`);
    return handler(init);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const callsTo = (fetchMock: ReturnType<typeof stubApi>, key: string) =>
  fetchMock.mock.calls.filter(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}` === key);
const bodyOf = (fetchMock: ReturnType<typeof stubApi>, key: string, index = 0) => JSON.parse(String(callsTo(fetchMock, key)[index]?.[1]?.body));

const formRegion = () => screen.getByRole('region', { name: 'Cobrar clase de prueba' });
const historyRegion = () => screen.getByRole('region', { name: 'Historial de clases de prueba' });

async function fillForm(user: ReturnType<typeof userEvent.setup>, values: { dni?: string; firstName?: string; lastName?: string; discipline?: string; method?: string } = {}) {
  const form = within(formRegion());
  await form.findByRole('option', { name: /Básquet/ });
  if (values.dni !== undefined) await user.type(form.getByLabelText('DNI'), values.dni);
  if (values.firstName !== undefined) await user.type(form.getByLabelText('Nombre'), values.firstName);
  if (values.lastName !== undefined) await user.type(form.getByLabelText('Apellido'), values.lastName);
  if (values.discipline) await user.selectOptions(form.getByLabelText('Disciplina'), values.discipline);
  if (values.method) await user.click(form.getByRole('radio', { name: values.method }));
}

async function chargeWith(user: ReturnType<typeof userEvent.setup>, values: Parameters<typeof fillForm>[1] = filled) {
  await fillForm(user, values);
  await user.click(within(formRegion()).getByRole('button', { name: 'Cobrar clase de prueba' }));
  await user.click(within(formRegion()).getByRole('button', { name: 'Confirmar cobro' }));
}

const filled = { dni: '28123456', firstName: 'Nora', lastName: 'Díaz', discipline: 'disc-1', method: 'Efectivo' };

describe('TrialClassesView history', () => {
  it('lists the trial classes newest first with their receipt, person, teacher, amount, method and state', async () => {
    stubApi();
    render(<TrialClassesView canCollect={false} canAnnul={false} />);

    const table = await within(historyRegion()).findByRole('table', { name: 'Clases de prueba' });
    expect(table.parentElement).toHaveClass('desk-card__scroll');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['10', '26/10/2026', 'Pablo Sosa', '30111222', 'Básquet', 'Marcos Peña', '$ 3.500', 'QR', 'Vigente', 'Descargar PDF']);
    expect(within(rows[1]!).getByText('9')).toBeInTheDocument();
    expect(within(rows[0]!).getByRole('link', { name: 'Descargar PDF' })).toHaveAttribute('href', `${BASE}/trial-2/receipt.pdf`);
  });

  it('says so when there are none, and shows the reason of an annulled one', async () => {
    stubApi({ [`GET ${BASE}`]: () => jsonResponse([]) });
    const { unmount } = render(<TrialClassesView canCollect={false} canAnnul={false} />);
    expect(await within(historyRegion()).findByText('Todavía no hay clases de prueba registradas.')).toBeInTheDocument();
    unmount();

    stubApi({ [`GET ${BASE}`]: () => jsonResponse([buildTrialClass({ annulment })]) });
    render(<TrialClassesView canCollect={false} canAnnul={false} />);
    expect(await screen.findByText('Anulada')).toBeInTheDocument();
    expect(screen.getByText('Motivo: Cobro duplicado')).toBeInTheDocument();
  });

  it('reports a failed read and offers to retry', async () => {
    const user = userEvent.setup();
    let attempts = 0;
    stubApi({ [`GET ${BASE}`]: () => (++attempts === 1 ? jsonResponse({ error: 'x', message: 'x' }, 500) : jsonResponse([older])) });
    render(<TrialClassesView canCollect={false} canAnnul={false} />);

    expect(await screen.findByText(/No se pudo cargar el historial/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Nora Díaz')).toBeInTheDocument();
  });

  it('filters by DNI and by discipline through the server, and clears the filters', async () => {
    const user = userEvent.setup();
    const fetchMock = stubApi({
      [`GET ${BASE}?dni=28123456`]: () => jsonResponse([older]),
      [`GET ${BASE}?dni=28123456&disciplineId=disc-1`]: () => jsonResponse([older]),
    });
    render(<TrialClassesView canCollect={false} canAnnul={false} />);
    await within(historyRegion()).findByText('Pablo Sosa');

    await user.type(within(historyRegion()).getByLabelText('Filtrar por DNI'), '28.123.456');
    await user.click(within(historyRegion()).getByRole('button', { name: 'Filtrar' }));
    await waitFor(() => expect(within(historyRegion()).queryByText('Pablo Sosa')).not.toBeInTheDocument());
    expect(callsTo(fetchMock, `GET ${BASE}?dni=28123456`)).toHaveLength(1);

    await user.selectOptions(within(historyRegion()).getByLabelText('Filtrar por disciplina'), 'disc-1');
    await user.click(within(historyRegion()).getByRole('button', { name: 'Filtrar' }));
    await waitFor(() => expect(callsTo(fetchMock, `GET ${BASE}?dni=28123456&disciplineId=disc-1`)).toHaveLength(1));

    await user.click(within(historyRegion()).getByRole('button', { name: 'Limpiar' }));
    expect(await within(historyRegion()).findByText('Pablo Sosa')).toBeInTheDocument();
    expect(within(historyRegion()).getByLabelText('Filtrar por DNI')).toHaveValue('');
  });

  it('does not ask the server for a DNI filter that cannot match', async () => {
    const user = userEvent.setup();
    const fetchMock = stubApi();
    render(<TrialClassesView canCollect={false} canAnnul={false} />);
    await within(historyRegion()).findByText('Pablo Sosa');

    await user.type(within(historyRegion()).getByLabelText('Filtrar por DNI'), '123');
    await user.click(within(historyRegion()).getByRole('button', { name: 'Filtrar' }));

    expect(await within(historyRegion()).findByText('Ingrese un DNI de 7 u 8 dígitos.')).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([url]) => String(url).startsWith(`${BASE}?`))).toHaveLength(0);
  });
});

describe('TrialClassesView charge form', () => {
  it('offers only the active disciplines with a trial price, showing the price', async () => {
    stubApi();
    render(<TrialClassesView canCollect canAnnul={false} />);

    const select = await within(formRegion()).findByLabelText('Disciplina');
    await within(formRegion()).findByRole('option', { name: 'Básquet · $ 3.000' });
    expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual(['Elija una disciplina', 'Básquet · $ 3.000']);
  });

  it('says so when no discipline can take trial classes', async () => {
    stubApi({}, [unpriced, inactive]);
    render(<TrialClassesView canCollect canAnnul={false} />);

    expect(await within(formRegion()).findByText('Ninguna disciplina activa tiene precio de clase de prueba. Avise a la jefatura de secretaría.')).toBeInTheDocument();
    expect(within(formRegion()).queryByRole('button', { name: 'Cobrar clase de prueba' })).not.toBeInTheDocument();
  });

  it('has no charge form without payments:collect, but keeps the history', async () => {
    stubApi();
    render(<TrialClassesView canCollect={false} canAnnul={false} />);

    expect(await screen.findByText('Pablo Sosa')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Cobrar clase de prueba' })).not.toBeInTheDocument();
  });

  it('opens already filled with what the search found', async () => {
    stubApi();
    render(<TrialClassesView canCollect canAnnul={false} prefill={{ dni: '28123456', firstName: 'Nora', lastName: 'Díaz' }} />);

    const form = within(formRegion());
    expect(await form.findByLabelText('DNI')).toHaveValue('28123456');
    expect(form.getByLabelText('Nombre')).toHaveValue('Nora');
    expect(form.getByLabelText('Apellido')).toHaveValue('Díaz');
  });

  it('asks for every field before charging, and confirms with the total', async () => {
    const user = userEvent.setup();
    const fetchMock = stubApi();
    render(<TrialClassesView canCollect canAnnul={false} />);
    await fillForm(user, { dni: '28123456' });

    expect(within(formRegion()).getByRole('button', { name: 'Cobrar clase de prueba' })).toBeDisabled();
    await fillForm(user, { firstName: 'Nora', lastName: 'Díaz', discipline: 'disc-1', method: 'Efectivo' });
    await user.click(within(formRegion()).getByRole('button', { name: 'Cobrar clase de prueba' }));

    expect(within(formRegion()).getByText('Se cobrarán $ 3.000 a Nora Díaz (DNI 28123456) por una clase de prueba de Básquet, en Efectivo.')).toBeInTheDocument();
    expect(callsTo(fetchMock, `POST ${BASE}`)).toHaveLength(0);

    await user.click(within(formRegion()).getByRole('button', { name: 'Volver' }));
    expect(within(formRegion()).queryByRole('button', { name: 'Confirmar cobro' })).not.toBeInTheDocument();
    expect(within(formRegion()).getByLabelText('Nombre')).toHaveValue('Nora');
  });

  it('charges with a request id, shows the receipt and its PDF, resets the form and re-reads the history', async () => {
    const user = userEvent.setup();
    const fetchMock = stubApi();
    render(<TrialClassesView canCollect canAnnul={false} />);
    await chargeWith(user, { ...filled, method: 'QR' });

    const status = await within(formRegion()).findByRole('status');
    expect(status).toHaveTextContent('Clase de prueba cobrada. Comprobante N.º 11.');
    expect(within(status).getByRole('link', { name: 'Descargar PDF' })).toHaveAttribute('href', `${BASE}/trial-3/receipt.pdf`);
    expect(bodyOf(fetchMock, `POST ${BASE}`)).toEqual({ dni: '28123456', firstName: 'Nora', lastName: 'Díaz', disciplineId: 'disc-1', method: 'qr', requestId: expect.stringMatching(/.{8,}/) });
    expect(within(formRegion()).getByLabelText('DNI')).toHaveValue('');
    expect(within(formRegion()).getByLabelText('Nombre')).toHaveValue('');
    await waitFor(() => expect(callsTo(fetchMock, `GET ${BASE}`)).toHaveLength(2));

    // The next charge is a new one: it gets its own request id.
    await chargeWith(user, { ...filled, method: 'QR' });
    await waitFor(() => expect(callsTo(fetchMock, `POST ${BASE}`)).toHaveLength(2));
    expect(bodyOf(fetchMock, `POST ${BASE}`, 1).requestId).not.toBe(bodyOf(fetchMock, `POST ${BASE}`, 0).requestId);
  });

  it('retries after a network failure with the same request id', async () => {
    const user = userEvent.setup();
    let attempts = 0;
    const fetchMock = stubApi({
      [`POST ${BASE}`]: () => {
        if (++attempts === 1) throw new TypeError('Failed to fetch');
        return jsonResponse(buildTrialClass({ id: 'trial-3', receiptNumber: 11 }), 201);
      },
    });
    render(<TrialClassesView canCollect canAnnul={false} />);
    await chargeWith(user);

    expect(await within(formRegion()).findByRole('alert')).toHaveTextContent('No se pudo conectar con el servidor.');
    await user.click(within(formRegion()).getByRole('button', { name: 'Confirmar cobro' }));
    expect(await within(formRegion()).findByRole('status')).toHaveTextContent('Comprobante N.º 11');
    expect(bodyOf(fetchMock, `POST ${BASE}`, 1).requestId).toBe(bodyOf(fetchMock, `POST ${BASE}`, 0).requestId);
  });

  it('explains in Spanish that the limit was reached, keeping the data typed', async () => {
    const user = userEvent.setup();
    stubApi({ [`POST ${BASE}`]: () => jsonResponse({ error: 'conflict', message: 'Trial class limit reached: 2 per person in this discipline' }, 409) });
    render(<TrialClassesView canCollect canAnnul={false} />);
    await chargeWith(user);

    expect(await within(formRegion()).findByRole('alert')).toHaveTextContent('Esta persona ya tomó 2 clases de prueba de esta disciplina.');
    expect(within(formRegion()).getByLabelText('Nombre')).toHaveValue('Nora');
  });

  it('shows the field errors of a rejected charge next to their fields', async () => {
    const user = userEvent.setup();
    stubApi({ [`POST ${BASE}`]: () => jsonResponse({ error: 'validation_error', message: 'x', fieldErrors: { dni: 'DNI must have 7 or 8 digits' } }, 400) });
    render(<TrialClassesView canCollect canAnnul={false} />);
    await chargeWith(user, { ...filled, dni: '1234567' });

    expect(await within(formRegion()).findByText('Ingrese un DNI de 7 u 8 dígitos.')).toBeInTheDocument();
    expect(within(formRegion()).getByLabelText('DNI')).toBeInvalid();
  });

  it('words a refused permission', async () => {
    const user = userEvent.setup();
    stubApi({ [`POST ${BASE}`]: () => jsonResponse({ error: 'forbidden', message: 'x' }, 403) });
    render(<TrialClassesView canCollect canAnnul={false} />);
    await chargeWith(user);

    expect(await within(formRegion()).findByRole('alert')).toHaveTextContent('No tiene permiso para realizar esta operación.');
  });
});

describe('TrialClassesView annulment', () => {
  const ANNUL = `POST ${BASE}/trial-2/annul`;

  it('offers Anular only to who may annul, and only on a trial class still valid', async () => {
    stubApi({ [`GET ${BASE}`]: () => jsonResponse([newer, buildTrialClass({ annulment })]) });
    const { unmount } = render(<TrialClassesView canCollect={false} canAnnul />);
    await screen.findByText('Pablo Sosa');
    expect(screen.getAllByRole('button', { name: /^Anular clase de prueba/ })).toHaveLength(1);
    unmount();

    stubApi();
    render(<TrialClassesView canCollect canAnnul={false} />);
    await screen.findByText('Pablo Sosa');
    expect(screen.queryByRole('button', { name: /^Anular clase de prueba/ })).not.toBeInTheDocument();
  });

  it('requires a reason, annuls and then shows the row as annulled', async () => {
    const user = userEvent.setup();
    let annulled = false;
    const fetchMock = stubApi({
      [`GET ${BASE}`]: () => jsonResponse([annulled ? { ...newer, annulment } : newer, older]),
      [ANNUL]: () => {
        annulled = true;
        return jsonResponse({ ...newer, annulment });
      },
    });
    render(<TrialClassesView canCollect={false} canAnnul />);
    await screen.findByText('Pablo Sosa');

    await user.click(screen.getByRole('button', { name: 'Anular clase de prueba 10' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar anulación' }));
    expect(screen.getByText('Indique el motivo de la anulación.')).toBeInTheDocument();
    expect(callsTo(fetchMock, ANNUL)).toHaveLength(0);

    await user.type(screen.getByLabelText('Motivo de la anulación'), ' Cobro duplicado ');
    await user.click(screen.getByRole('button', { name: 'Confirmar anulación' }));

    expect(await screen.findByText('Anulada')).toBeInTheDocument();
    expect(screen.getByText('Motivo: Cobro duplicado')).toBeInTheDocument();
    expect(bodyOf(fetchMock, ANNUL)).toEqual({ reason: 'Cobro duplicado' });
    expect(screen.queryByRole('button', { name: 'Anular clase de prueba 10' })).not.toBeInTheDocument();
  });

  it('keeps the form open and explains a failed annulment', async () => {
    const user = userEvent.setup();
    stubApi({ [ANNUL]: () => jsonResponse({ error: 'conflict', message: 'Trial class is already annulled' }, 409) });
    render(<TrialClassesView canCollect={false} canAnnul />);
    await screen.findByText('Pablo Sosa');
    await user.click(screen.getByRole('button', { name: 'Anular clase de prueba 10' }));
    await user.type(screen.getByLabelText('Motivo de la anulación'), 'Error');
    await user.click(screen.getByRole('button', { name: 'Confirmar anulación' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('La clase de prueba ya estaba anulada.');
    expect(screen.getByLabelText('Motivo de la anulación')).toBeInTheDocument();
  });
});

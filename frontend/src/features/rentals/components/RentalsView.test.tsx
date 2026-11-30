import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../members/test/fixtures';
import { buildAgreement, buildRentalCharge, buildSpace, buildTenant } from '../test/fixtures';
import { RentalsView } from './RentalsView';

beforeEach(() => {
  // Only the clock is faked: the current month decides the default month of a charge.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 10, 15, 12, 0, 0));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type Handler = (init?: RequestInit) => Response | Promise<Response>;

const BASE = '/api/rentals';
const SPACES = `GET ${BASE}/spaces`;
const TENANTS = `GET ${BASE}/tenants`;
const AGREEMENTS = `GET ${BASE}/agreements`;
const CHARGES = `GET ${BASE}/charges`;
const CHARGE = `POST ${BASE}/charges`;

const buffet = buildSpace();
const hall = buildSpace({ id: 'space-2', name: 'Salón' });
const court = buildSpace({ id: 'space-3', name: 'Cancha', active: false });
const cafe = buildTenant();
const gym = buildTenant({ id: 'tenant-2', name: 'Gimnasio Sur', contact: undefined, taxId: undefined, active: false });
const school = buildTenant({ id: 'tenant-3', name: 'Escuela Norte', contact: 'escuela@example.com', taxId: '20123456' });
const agreement = buildAgreement();

const newer = buildRentalCharge({ id: 'charge-2', receiptNumber: 14, period: '2026-11', tenantName: 'Escuela Norte', tenantId: 'tenant-3', spaceName: 'Salón', spaceId: 'space-2', amount: 45000, method: 'transfer', date: '2026-11-26' });
const older = buildRentalCharge({ id: 'charge-1', receiptNumber: 12, period: '2026-10', date: '2026-10-20' });
const annulment = { reason: 'Cobro duplicado', by: 'user-1', at: '2026-11-26T16:00:00.000Z' };

/** Routes every request by `METHOD url`; a request nobody expects fails the test loudly. */
function stubApi(overrides: Record<string, Handler> = {}) {
  const routes: Record<string, Handler> = {
    [SPACES]: () => jsonResponse([buffet, hall, court]),
    [TENANTS]: () => jsonResponse([cafe, school, gym]),
    [AGREEMENTS]: () => jsonResponse([agreement]),
    [CHARGES]: () => jsonResponse([newer, older]),
    [CHARGE]: () => jsonResponse(buildRentalCharge({ id: 'charge-3', receiptNumber: 15 }), 201),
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

type Stub = ReturnType<typeof stubApi>;
const callsTo = (fetchMock: Stub, key: string) => fetchMock.mock.calls.filter(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}` === key);
const bodyOf = (fetchMock: Stub, key: string, index = 0) => JSON.parse(String(callsTo(fetchMock, key)[index]?.[1]?.body));

type User = ReturnType<typeof userEvent.setup>;

const ALL = { canCollect: true, canAnnul: true, canManage: true };
const NONE = { canCollect: false, canAnnul: false, canManage: false };

async function openTab(user: User, name: string) {
  await user.click(screen.getByRole('tab', { name }));
}

describe('RentalsView tabs', () => {
  it('offers charging, the history and the three catalogs, opening on the charge', async () => {
    stubApi();
    render(<RentalsView {...ALL} />);

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Cobrar', 'Historial', 'Inquilinos', 'Espacios', 'Convenios']);
    expect(screen.getByRole('tab', { name: 'Cobrar' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('region', { name: 'Cobrar alquiler' })).toBeInTheDocument();
  });

  it('has no charge tab without payments:collect and opens on the history', async () => {
    stubApi();
    render(<RentalsView {...NONE} />);

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Historial', 'Inquilinos', 'Espacios', 'Convenios']);
    expect(await screen.findByRole('region', { name: 'Historial de alquileres' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Cobrar alquiler' })).not.toBeInTheDocument();
  });
});

describe('RentalsView charge form', () => {
  const form = () => within(screen.getByRole('region', { name: 'Cobrar alquiler' }));

  async function openForm() {
    const user = userEvent.setup();
    const fetchMock = stubApi();
    render(<RentalsView {...ALL} />);
    await form().findByRole('option', { name: 'Café del Club' });
    return { user, fetchMock };
  }

  async function fill(user: User, values: { tenant?: string; space?: string; period?: string; amount?: string; method?: string } = {}) {
    if (values.tenant) await user.selectOptions(form().getByLabelText('Inquilino'), values.tenant);
    if (values.space) await user.selectOptions(form().getByLabelText('Espacio'), values.space);
    if (values.period) await user.selectOptions(form().getByLabelText('Mes'), values.period);
    if (values.amount !== undefined) {
      await user.clear(form().getByLabelText('Importe'));
      await user.type(form().getByLabelText('Importe'), values.amount);
    }
    if (values.method) await user.click(form().getByRole('radio', { name: values.method }));
  }

  const complete = { tenant: 'tenant-1', space: 'space-1', method: 'Efectivo' };

  async function chargeWith(user: User, values: Parameters<typeof fill>[1] = complete) {
    await fill(user, values);
    await user.click(form().getByRole('button', { name: 'Cobrar alquiler' }));
    await user.click(form().getByRole('button', { name: 'Confirmar cobro' }));
  }

  it('labels the payment method group', async () => {
    await openForm();

    expect(form().getByText('Medio de pago')).toBeInTheDocument();
    expect(form().getByRole('radiogroup', { name: 'Medio de pago' })).toBeInTheDocument();
  });

  it('offers only the active tenants and spaces and the months from a year back to three ahead, on the current one', async () => {
    await openForm();

    expect(within(form().getByLabelText('Inquilino')).getAllByRole('option').map((option) => option.textContent)).toEqual(['Elija un inquilino', 'Café del Club', 'Escuela Norte']);
    expect(within(form().getByLabelText('Espacio')).getAllByRole('option').map((option) => option.textContent)).toEqual(['Elija un espacio', 'Buffet', 'Salón']);
    const months = within(form().getByLabelText('Mes')).getAllByRole('option').map((option) => option.textContent);
    expect(months).toHaveLength(16);
    expect(months[0]).toBe('11/2025');
    expect(months[15]).toBe('02/2027');
    expect(form().getByLabelText('Mes')).toHaveValue('2026-11');
  });

  it('prefills the amount from the active agreement and lets it be corrected', async () => {
    const { user } = await openForm();

    await fill(user, { tenant: 'tenant-1', space: 'space-1' });
    expect(form().getByLabelText('Importe')).toHaveValue('80000');

    await fill(user, { amount: '85000' });
    expect(form().getByLabelText('Importe')).toHaveValue('85000');

    await fill(user, { space: 'space-2' });
    expect(form().getByLabelText('Importe')).toHaveValue('');
  });

  it('needs the amount when the tenant has no agreement for the space', async () => {
    const { user } = await openForm();
    await fill(user, { tenant: 'tenant-3', space: 'space-2', method: 'Efectivo' });

    expect(form().getByRole('button', { name: 'Cobrar alquiler' })).toBeDisabled();
    await fill(user, { amount: '45000' });
    expect(form().getByRole('button', { name: 'Cobrar alquiler' })).toBeEnabled();
  });

  it('asks for every field before charging, and confirms with the total', async () => {
    const { user, fetchMock } = await openForm();
    await fill(user, { tenant: 'tenant-1', space: 'space-1' });
    expect(form().getByRole('button', { name: 'Cobrar alquiler' })).toBeDisabled();

    await fill(user, { method: 'Efectivo' });
    await user.click(form().getByRole('button', { name: 'Cobrar alquiler' }));

    expect(form().getByText('Se cobrarán $ 80.000 a Café del Club por el alquiler de Buffet de 11/2026, en Efectivo.')).toBeInTheDocument();
    expect(callsTo(fetchMock, CHARGE)).toHaveLength(0);

    await user.click(form().getByRole('button', { name: 'Volver' }));
    expect(form().queryByRole('button', { name: 'Confirmar cobro' })).not.toBeInTheDocument();
    expect(form().getByLabelText('Importe')).toHaveValue('80000');
  });

  it('charges with a request id, shows the receipt and its PDF, and resets the form', async () => {
    const { user, fetchMock } = await openForm();
    await chargeWith(user, { ...complete, period: '2026-10', method: 'QR' });

    const status = await form().findByRole('status');
    expect(status).toHaveTextContent('Alquiler cobrado. Comprobante N.º 15.');
    expect(within(status).getByRole('link', { name: 'Descargar PDF' })).toHaveAttribute('href', `${BASE}/charges/charge-3/receipt.pdf`);
    expect(bodyOf(fetchMock, CHARGE)).toEqual({ tenantId: 'tenant-1', spaceId: 'space-1', period: '2026-10', amount: 80000, method: 'qr', requestId: expect.stringMatching(/.{8,}/) });
    expect(form().getByLabelText('Inquilino')).toHaveValue('');
    expect(form().getByLabelText('Mes')).toHaveValue('2026-11');

    // The next charge is a new one: it gets its own request id.
    await chargeWith(user, { ...complete, period: '2026-09' });
    await waitFor(() => expect(callsTo(fetchMock, CHARGE)).toHaveLength(2));
    expect(bodyOf(fetchMock, CHARGE, 1).requestId).not.toBe(bodyOf(fetchMock, CHARGE, 0).requestId);
  });

  it('retries after a network failure with the same request id', async () => {
    const user = userEvent.setup();
    let attempts = 0;
    const fetchMock = stubApi({
      [CHARGE]: () => {
        if (++attempts === 1) throw new TypeError('Failed to fetch');
        return jsonResponse(buildRentalCharge({ id: 'charge-3', receiptNumber: 15 }), 201);
      },
    });
    render(<RentalsView {...ALL} />);
    await form().findByRole('option', { name: 'Café del Club' });
    await chargeWith(user);

    expect(await form().findByRole('alert')).toHaveTextContent('No se pudo conectar con el servidor.');
    await user.click(form().getByRole('button', { name: 'Confirmar cobro' }));
    expect(await form().findByRole('status')).toHaveTextContent('Comprobante N.º 15');
    expect(bodyOf(fetchMock, CHARGE, 1).requestId).toBe(bodyOf(fetchMock, CHARGE, 0).requestId);
  });

  it('shows the bank reference and the transfer date only for a transfer, and sends them', async () => {
    const { user, fetchMock } = await openForm();
    await fill(user, { tenant: 'tenant-1', space: 'space-1', method: 'Efectivo' });
    expect(form().queryByLabelText('Referencia bancaria')).not.toBeInTheDocument();
    expect(form().queryByLabelText('Fecha de la transferencia')).not.toBeInTheDocument();

    await fill(user, { method: 'Transferencia' });
    await user.type(form().getByLabelText('Referencia bancaria'), ' TR-998 ');
    expect(form().getByLabelText('Fecha de la transferencia')).toHaveAttribute('max', '2026-11-15');
    await user.type(form().getByLabelText('Fecha de la transferencia'), '2026-11-10');
    await user.click(form().getByRole('button', { name: 'Cobrar alquiler' }));
    await user.click(form().getByRole('button', { name: 'Confirmar cobro' }));

    await form().findByRole('status');
    expect(bodyOf(fetchMock, CHARGE)).toMatchObject({ method: 'transfer', transferReference: 'TR-998', transferDate: '2026-11-10' });
  });

  it('drops the transfer details when the method changes away from a transfer', async () => {
    const { user, fetchMock } = await openForm();
    await fill(user, { tenant: 'tenant-1', space: 'space-1', method: 'Transferencia' });
    await user.type(form().getByLabelText('Referencia bancaria'), 'TR-998');
    await fill(user, { method: 'Débito' });
    await user.click(form().getByRole('button', { name: 'Cobrar alquiler' }));
    await user.click(form().getByRole('button', { name: 'Confirmar cobro' }));

    await form().findByRole('status');
    expect(bodyOf(fetchMock, CHARGE)).not.toHaveProperty('transferReference');
  });

  it('explains in Spanish that the month was already charged, keeping the data', async () => {
    const user = userEvent.setup();
    stubApi({ [CHARGE]: () => jsonResponse({ error: 'conflict', message: 'This month was already charged for this tenant and space' }, 409) });
    render(<RentalsView {...ALL} />);
    await form().findByRole('option', { name: 'Café del Club' });
    await chargeWith(user);

    expect(await form().findByRole('alert')).toHaveTextContent('Ese mes ya está cobrado para este inquilino y espacio.');
    expect(form().getByLabelText('Inquilino')).toHaveValue('tenant-1');
  });

  it('shows the field errors of a rejected charge next to their fields', async () => {
    const user = userEvent.setup();
    stubApi({ [CHARGE]: () => jsonResponse({ error: 'validation_error', message: 'x', fieldErrors: { amount: 'Required: the tenant has no active agreement for this space' } }, 400) });
    render(<RentalsView {...ALL} />);
    await form().findByRole('option', { name: 'Café del Club' });
    await chargeWith(user);

    expect(await form().findByText('Ingrese el importe en pesos: este inquilino no tiene un convenio activo para este espacio.')).toBeInTheDocument();
    expect(form().getByLabelText('Importe')).toBeInvalid();
  });

  it('words a refused permission', async () => {
    const user = userEvent.setup();
    stubApi({ [CHARGE]: () => jsonResponse({ error: 'forbidden', message: 'x' }, 403) });
    render(<RentalsView {...ALL} />);
    await form().findByRole('option', { name: 'Café del Club' });
    await chargeWith(user);

    expect(await form().findByRole('alert')).toHaveTextContent('No tiene permiso para realizar esta operación.');
  });

  it('says so when there is no active tenant or space to charge', async () => {
    stubApi({ [TENANTS]: () => jsonResponse([gym]) });
    render(<RentalsView {...ALL} />);

    expect(await form().findByText('Para cobrar un alquiler hace falta al menos un inquilino y un espacio activos.')).toBeInTheDocument();
    expect(form().queryByRole('button', { name: 'Cobrar alquiler' })).not.toBeInTheDocument();
  });

  it('reports a failed catalog read and offers to retry', async () => {
    const user = userEvent.setup();
    let attempts = 0;
    stubApi({ [SPACES]: () => (++attempts === 1 ? jsonResponse({ error: 'x', message: 'x' }, 500) : jsonResponse([buffet])) });
    render(<RentalsView {...ALL} />);

    expect(await form().findByText(/No se pudieron cargar los inquilinos y espacios/)).toBeInTheDocument();
    await user.click(form().getByRole('button', { name: 'Reintentar' }));
    expect(await form().findByRole('option', { name: 'Café del Club' })).toBeInTheDocument();
  });
});

describe('RentalsView history', () => {
  const history = () => within(screen.getByRole('region', { name: 'Historial de alquileres' }));

  async function openHistory(props = NONE) {
    const user = userEvent.setup();
    const fetchMock = stubApi();
    render(<RentalsView {...props} />);
    await history().findByRole('table', { name: 'Alquileres' });
    return { user, fetchMock };
  }

  it('lists the rentals newest first with receipt, tenant, space, month, amount, method and state', async () => {
    await openHistory();

    const table = history().getByRole('table', { name: 'Alquileres' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['14', '26/11/2026', 'Escuela Norte', 'Salón', '11/2026', '$ 45.000', 'Transferencia', 'Vigente', 'Descargar PDF']);
    expect(within(rows[0]!).getByRole('link', { name: 'Descargar PDF' })).toHaveAttribute('href', `${BASE}/charges/charge-2/receipt.pdf`);
    expect(within(rows[1]!).getByText('12')).toBeInTheDocument();
  });

  it('shows the reference of a transfer and the reason of an annulled rental', async () => {
    stubApi({ [CHARGES]: () => jsonResponse([{ ...newer, transferReference: 'TR-998', transferDate: '2026-11-24' }, { ...older, annulment }]) });
    render(<RentalsView {...NONE} />);

    expect(await history().findByText('Referencia: TR-998 · Transferido el 24/11/2026')).toBeInTheDocument();
    expect(history().getByText('Anulado')).toBeInTheDocument();
    expect(history().getByText('Motivo: Cobro duplicado')).toBeInTheDocument();
  });

  it('says so when there are none, and reports a failed read with a retry', async () => {
    const user = userEvent.setup();
    let attempts = 0;
    stubApi({ [CHARGES]: () => (++attempts === 1 ? jsonResponse({ error: 'x', message: 'x' }, 500) : jsonResponse([])) });
    render(<RentalsView {...NONE} />);

    expect(await history().findByText(/No se pudo cargar el historial/)).toBeInTheDocument();
    await user.click(history().getByRole('button', { name: 'Reintentar' }));
    expect(await history().findByText('Todavía no hay alquileres registrados.')).toBeInTheDocument();
  });

  it('filters by tenant, space and month through the server, and clears the filters', async () => {
    const user = userEvent.setup();
    const fetchMock = stubApi({
      [`${CHARGES}?tenantId=tenant-1`]: () => jsonResponse([older]),
      [`${CHARGES}?tenantId=tenant-1&spaceId=space-1&period=2026-10`]: () => jsonResponse([older]),
    });
    render(<RentalsView {...NONE} />);
    await history().findByRole('table', { name: 'Alquileres' });
    await history().findByRole('option', { name: 'Café del Club' });

    await user.selectOptions(history().getByLabelText('Filtrar por inquilino'), 'tenant-1');
    await user.click(history().getByRole('button', { name: 'Filtrar' }));
    await waitFor(() => expect(within(history().getByRole('table')).queryByText('Escuela Norte')).not.toBeInTheDocument());
    expect(callsTo(fetchMock, `${CHARGES}?tenantId=tenant-1`)).toHaveLength(1);

    await user.selectOptions(history().getByLabelText('Filtrar por espacio'), 'space-1');
    fireMonth(history().getByLabelText('Filtrar por mes'), '2026-10');
    await user.click(history().getByRole('button', { name: 'Filtrar' }));
    await waitFor(() => expect(callsTo(fetchMock, `${CHARGES}?tenantId=tenant-1&spaceId=space-1&period=2026-10`)).toHaveLength(1));

    await user.click(history().getByRole('button', { name: 'Limpiar' }));
    await waitFor(() => expect(within(history().getByRole('table')).getByText('Escuela Norte')).toBeInTheDocument());
    expect(history().getByLabelText('Filtrar por inquilino')).toHaveValue('');
  });

  it('offers Anular only to who may annul, and only on a rental still valid', async () => {
    stubApi({ [CHARGES]: () => jsonResponse([newer, { ...older, annulment }]) });
    const { unmount } = render(<RentalsView {...NONE} canAnnul />);
    await history().findByRole('table', { name: 'Alquileres' });
    expect(screen.getAllByRole('button', { name: /^Anular alquiler/ })).toHaveLength(1);
    unmount();

    stubApi();
    render(<RentalsView {...NONE} />);
    await history().findByRole('table', { name: 'Alquileres' });
    expect(screen.queryByRole('button', { name: /^Anular alquiler/ })).not.toBeInTheDocument();
  });

  it('requires a reason, annuls and then shows the row as annulled', async () => {
    const user = userEvent.setup();
    let annulled = false;
    const fetchMock = stubApi({
      [CHARGES]: () => jsonResponse([annulled ? { ...newer, annulment } : newer, older]),
      [`POST ${BASE}/charges/charge-2/annul`]: () => {
        annulled = true;
        return jsonResponse({ ...newer, annulment });
      },
    });
    render(<RentalsView {...NONE} canAnnul />);
    await history().findByRole('table', { name: 'Alquileres' });

    await user.click(screen.getByRole('button', { name: 'Anular alquiler 14' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar anulación' }));
    expect(screen.getByText('Indique el motivo de la anulación.')).toBeInTheDocument();
    expect(callsTo(fetchMock, `POST ${BASE}/charges/charge-2/annul`)).toHaveLength(0);

    await user.type(screen.getByLabelText('Motivo de la anulación'), ' Cobro duplicado ');
    await user.click(screen.getByRole('button', { name: 'Confirmar anulación' }));

    expect(await screen.findByText('Anulado')).toBeInTheDocument();
    expect(bodyOf(fetchMock, `POST ${BASE}/charges/charge-2/annul`)).toEqual({ reason: 'Cobro duplicado' });
    expect(screen.queryByRole('button', { name: 'Anular alquiler 14' })).not.toBeInTheDocument();
  });

  it('keeps the form open and explains a failed annulment', async () => {
    const user = userEvent.setup();
    stubApi({ [`POST ${BASE}/charges/charge-2/annul`]: () => jsonResponse({ error: 'conflict', message: 'Rental charge is already annulled' }, 409) });
    render(<RentalsView {...NONE} canAnnul />);
    await history().findByRole('table', { name: 'Alquileres' });
    await user.click(screen.getByRole('button', { name: 'Anular alquiler 14' }));
    await user.type(screen.getByLabelText('Motivo de la anulación'), 'Error');
    await user.click(screen.getByRole('button', { name: 'Confirmar anulación' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('El alquiler ya estaba anulado.');
    expect(screen.getByLabelText('Motivo de la anulación')).toBeInTheDocument();
  });
});

// A month input does not take typed text in a test: its value is set the way the browser does.
function fireMonth(input: HTMLElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('RentalsView tenants', () => {
  const panel = () => within(screen.getByRole('region', { name: 'Inquilinos' }));

  async function openTenants(props = ALL, overrides: Record<string, Handler> = {}) {
    const user = userEvent.setup();
    const fetchMock = stubApi(overrides);
    render(<RentalsView {...props} />);
    await openTab(user, 'Inquilinos');
    await panel().findByText('Café del Club');
    return { user, fetchMock };
  }

  it('lists the tenants by name with contact, tax id and state, inactive ones marked', async () => {
    await openTenants();

    const rows = panel().getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell').slice(0, 4).map((cell) => cell.textContent))).toEqual([
      ['Café del Club', '1155550000', '30-71234567-8', 'Activo'],
      ['Escuela Norte', 'escuela@example.com', '20123456', 'Activo'],
      ['Gimnasio Sur', '—', '—', 'Inactivo'],
    ]);
  });

  it('is read-only without rentals:manage', async () => {
    await openTenants({ ...ALL, canManage: false });

    expect(panel().queryByRole('button', { name: 'Nuevo inquilino' })).not.toBeInTheDocument();
    expect(panel().queryByRole('button', { name: /^Editar/ })).not.toBeInTheDocument();
    expect(panel().queryByRole('button', { name: /^Dar de baja/ })).not.toBeInTheDocument();
  });

  it('creates a tenant with only the fields that were filled and re-reads the list', async () => {
    let created = false;
    const { user, fetchMock } = await openTenants(ALL, {
      [TENANTS]: () => jsonResponse(created ? [cafe, school, gym, buildTenant({ id: 'tenant-4', name: 'Kiosco' })] : [cafe, school, gym]),
      [`POST ${BASE}/tenants`]: () => {
        created = true;
        return jsonResponse(buildTenant({ id: 'tenant-4', name: 'Kiosco' }), 201);
      },
    });

    await user.click(panel().getByRole('button', { name: 'Nuevo inquilino' }));
    await user.type(panel().getByLabelText('Nombre'), '  Kiosco ');
    await user.type(panel().getByLabelText('CUIT/DNI'), '20-12345678-9');
    await user.click(panel().getByRole('button', { name: 'Guardar' }));

    expect(await panel().findByText('Kiosco')).toBeInTheDocument();
    expect(bodyOf(fetchMock, `POST ${BASE}/tenants`)).toEqual({ name: 'Kiosco', taxId: '20-12345678-9' });
    expect(panel().queryByLabelText('Nombre')).not.toBeInTheDocument();
  });

  it('asks for the name and shows the server field errors next to their fields', async () => {
    const { user, fetchMock } = await openTenants(ALL, {
      [`POST ${BASE}/tenants`]: () => jsonResponse({ error: 'validation_error', message: 'x', fieldErrors: { taxId: 'Must be a DNI (7 or 8 digits) or a CUIT (11 digits)' } }, 400),
    });

    await user.click(panel().getByRole('button', { name: 'Nuevo inquilino' }));
    expect(panel().getByRole('button', { name: 'Guardar' })).toBeDisabled();
    await user.type(panel().getByLabelText('Nombre'), 'Kiosco');
    await user.type(panel().getByLabelText('CUIT/DNI'), '12');
    await user.click(panel().getByRole('button', { name: 'Guardar' }));

    expect(await panel().findByText('Ingrese un DNI (7 u 8 dígitos) o un CUIT (11 dígitos).')).toBeInTheDocument();
    expect(panel().getByLabelText('CUIT/DNI')).toBeInvalid();
    expect(callsTo(fetchMock, `POST ${BASE}/tenants`)).toHaveLength(1);
  });

  it('edits a tenant already filled in, sending the whole record so a cleared field is dropped', async () => {
    const { user, fetchMock } = await openTenants(ALL, { [`PUT ${BASE}/tenants/tenant-1`]: () => jsonResponse(cafe) });

    await user.click(panel().getByRole('button', { name: 'Editar Café del Club' }));
    expect(panel().getByLabelText('Nombre')).toHaveValue('Café del Club');
    expect(panel().getByLabelText('Contacto')).toHaveValue('1155550000');
    await user.clear(panel().getByLabelText('Contacto'));
    await user.click(panel().getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(callsTo(fetchMock, `PUT ${BASE}/tenants/tenant-1`)).toHaveLength(1));
    expect(bodyOf(fetchMock, `PUT ${BASE}/tenants/tenant-1`)).toEqual({ name: 'Café del Club', taxId: '30712345678' });
  });

  it('deactivates an active tenant and reactivates an inactive one', async () => {
    const { user, fetchMock } = await openTenants(ALL, {
      [`POST ${BASE}/tenants/tenant-1/deactivate`]: () => jsonResponse({ ...cafe, active: false }),
      [`POST ${BASE}/tenants/tenant-2/reactivate`]: () => jsonResponse({ ...gym, active: true }),
    });

    expect(panel().queryByRole('button', { name: 'Reactivar Café del Club' })).not.toBeInTheDocument();
    await user.click(panel().getByRole('button', { name: 'Dar de baja Café del Club' }));
    await waitFor(() => expect(callsTo(fetchMock, `POST ${BASE}/tenants/tenant-1/deactivate`)).toHaveLength(1));

    await user.click(panel().getByRole('button', { name: 'Reactivar Gimnasio Sur' }));
    await waitFor(() => expect(callsTo(fetchMock, `POST ${BASE}/tenants/tenant-2/reactivate`)).toHaveLength(1));
    await waitFor(() => expect(callsTo(fetchMock, TENANTS).length).toBeGreaterThanOrEqual(3));
  });

  it('explains a failed status change in Spanish', async () => {
    const { user } = await openTenants(ALL, {
      [`POST ${BASE}/tenants/tenant-1/deactivate`]: () => jsonResponse({ error: 'conflict', message: 'Tenant is already inactive' }, 409),
    });

    await user.click(panel().getByRole('button', { name: 'Dar de baja Café del Club' }));
    expect(await panel().findByRole('alert')).toHaveTextContent('El registro ya estaba inactivo. Actualice la pantalla.');
  });
});

describe('RentalsView spaces', () => {
  const panel = () => within(screen.getByRole('region', { name: 'Espacios' }));

  async function openSpaces(props = ALL, overrides: Record<string, Handler> = {}) {
    const user = userEvent.setup();
    const fetchMock = stubApi(overrides);
    render(<RentalsView {...props} />);
    await openTab(user, 'Espacios');
    await panel().findByText('Buffet');
    return { user, fetchMock };
  }

  it('lists the spaces with their state and is read-only without rentals:manage', async () => {
    await openSpaces({ ...ALL, canManage: false });

    const rows = panel().getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell').slice(0, 2).map((cell) => cell.textContent))).toEqual([
      ['Buffet', 'Activo'],
      ['Salón', 'Activo'],
      ['Cancha', 'Inactivo'],
    ]);
    expect(panel().queryByRole('button', { name: 'Nuevo espacio' })).not.toBeInTheDocument();
    expect(panel().queryByRole('button', { name: /^Editar/ })).not.toBeInTheDocument();
  });

  it('creates a space', async () => {
    const { user, fetchMock } = await openSpaces(ALL, { [`POST ${BASE}/spaces`]: () => jsonResponse(buildSpace({ id: 'space-4', name: 'Gimnasio' }), 201) });

    await user.click(panel().getByRole('button', { name: 'Nuevo espacio' }));
    await user.type(panel().getByLabelText('Nombre'), 'Gimnasio');
    await user.click(panel().getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(callsTo(fetchMock, `POST ${BASE}/spaces`)).toHaveLength(1));
    expect(bodyOf(fetchMock, `POST ${BASE}/spaces`)).toEqual({ name: 'Gimnasio' });
  });

  it('says that the name is taken, keeping the form open', async () => {
    const { user } = await openSpaces(ALL, { [`PUT ${BASE}/spaces/space-2`]: () => jsonResponse({ error: 'conflict', message: 'A space with this name already exists' }, 409) });

    await user.click(panel().getByRole('button', { name: 'Editar Salón' }));
    await user.clear(panel().getByLabelText('Nombre'));
    await user.type(panel().getByLabelText('Nombre'), 'buffet');
    await user.click(panel().getByRole('button', { name: 'Guardar' }));

    expect(await panel().findByRole('alert')).toHaveTextContent('Ya existe un espacio con ese nombre.');
    expect(panel().getByLabelText('Nombre')).toHaveValue('buffet');
  });

  it('deactivates and reactivates a space', async () => {
    const { user, fetchMock } = await openSpaces(ALL, {
      [`POST ${BASE}/spaces/space-1/deactivate`]: () => jsonResponse({ ...buffet, active: false }),
      [`POST ${BASE}/spaces/space-3/reactivate`]: () => jsonResponse({ ...court, active: true }),
    });

    await user.click(panel().getByRole('button', { name: 'Dar de baja Buffet' }));
    await user.click(panel().getByRole('button', { name: 'Reactivar Cancha' }));
    await waitFor(() => expect(callsTo(fetchMock, `POST ${BASE}/spaces/space-1/deactivate`)).toHaveLength(1));
    await waitFor(() => expect(callsTo(fetchMock, `POST ${BASE}/spaces/space-3/reactivate`)).toHaveLength(1));
  });
});

describe('RentalsView agreements', () => {
  const panel = () => within(screen.getByRole('region', { name: 'Convenios' }));

  async function openAgreements(props = ALL, overrides: Record<string, Handler> = {}) {
    const user = userEvent.setup();
    const fetchMock = stubApi({ [AGREEMENTS]: () => jsonResponse([agreement, buildAgreement({ id: 'agreement-2', tenantId: 'tenant-2', spaceId: 'space-3', monthlyAmount: 30000, active: false })]), ...overrides });
    render(<RentalsView {...props} />);
    await openTab(user, 'Convenios');
    await panel().findByText('Café del Club');
    return { user, fetchMock };
  }

  it('lists each agreement with its tenant, space, monthly amount and state', async () => {
    await openAgreements({ ...ALL, canManage: false });

    const rows = panel().getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell').slice(0, 4).map((cell) => cell.textContent))).toEqual([
      ['Café del Club', 'Buffet', '$ 80.000', 'Activo'],
      ['Gimnasio Sur', 'Cancha', '$ 30.000', 'Inactivo'],
    ]);
    expect(panel().queryByRole('button', { name: 'Nuevo convenio' })).not.toBeInTheDocument();
  });

  it('creates an agreement between an active tenant and an active space', async () => {
    const { user, fetchMock } = await openAgreements(ALL, { [`POST ${BASE}/agreements`]: () => jsonResponse(buildAgreement({ id: 'agreement-3' }), 201) });

    await user.click(panel().getByRole('button', { name: 'Nuevo convenio' }));
    expect(within(panel().getByLabelText('Inquilino')).getAllByRole('option').map((option) => option.textContent)).toEqual(['Elija un inquilino', 'Café del Club', 'Escuela Norte']);
    expect(within(panel().getByLabelText('Espacio')).getAllByRole('option').map((option) => option.textContent)).toEqual(['Elija un espacio', 'Buffet', 'Salón']);
    expect(panel().getByRole('button', { name: 'Guardar' })).toBeDisabled();

    await user.selectOptions(panel().getByLabelText('Inquilino'), 'tenant-3');
    await user.selectOptions(panel().getByLabelText('Espacio'), 'space-2');
    await user.type(panel().getByLabelText('Importe mensual'), '45000');
    await user.click(panel().getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(callsTo(fetchMock, `POST ${BASE}/agreements`)).toHaveLength(1));
    expect(bodyOf(fetchMock, `POST ${BASE}/agreements`)).toEqual({ tenantId: 'tenant-3', spaceId: 'space-2', monthlyAmount: 45000 });
  });

  it('says that the tenant already has an active agreement for the space', async () => {
    const { user } = await openAgreements(ALL, {
      [`POST ${BASE}/agreements`]: () => jsonResponse({ error: 'conflict', message: 'This tenant already has an active agreement for this space' }, 409),
    });

    await user.click(panel().getByRole('button', { name: 'Nuevo convenio' }));
    await user.selectOptions(panel().getByLabelText('Inquilino'), 'tenant-1');
    await user.selectOptions(panel().getByLabelText('Espacio'), 'space-1');
    await user.type(panel().getByLabelText('Importe mensual'), '1');
    await user.click(panel().getByRole('button', { name: 'Guardar' }));

    expect(await panel().findByRole('alert')).toHaveTextContent('Este inquilino ya tiene un convenio activo para este espacio.');
  });

  it('edits only the amount of an agreement, naming its tenant and space', async () => {
    const { user, fetchMock } = await openAgreements(ALL, { [`PUT ${BASE}/agreements/agreement-1`]: () => jsonResponse(agreement) });

    await user.click(panel().getByRole('button', { name: 'Editar convenio de Café del Club en Buffet' }));
    expect(panel().queryByLabelText('Inquilino')).not.toBeInTheDocument();
    expect(panel().getByText('Café del Club · Buffet')).toBeInTheDocument();
    expect(panel().getByLabelText('Importe mensual')).toHaveValue('80000');
    await user.clear(panel().getByLabelText('Importe mensual'));
    await user.type(panel().getByLabelText('Importe mensual'), '90000');
    await user.click(panel().getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(callsTo(fetchMock, `PUT ${BASE}/agreements/agreement-1`)).toHaveLength(1));
    expect(bodyOf(fetchMock, `PUT ${BASE}/agreements/agreement-1`)).toEqual({ monthlyAmount: 90000 });
  });

  it('deactivates and reactivates an agreement', async () => {
    const { user, fetchMock } = await openAgreements(ALL, {
      [`POST ${BASE}/agreements/agreement-1/deactivate`]: () => jsonResponse({ ...agreement, active: false }),
      [`POST ${BASE}/agreements/agreement-2/reactivate`]: () => jsonResponse({ ...agreement, id: 'agreement-2' }),
    });

    await user.click(panel().getByRole('button', { name: 'Dar de baja convenio de Café del Club en Buffet' }));
    await user.click(panel().getByRole('button', { name: 'Reactivar convenio de Gimnasio Sur en Cancha' }));
    await waitFor(() => expect(callsTo(fetchMock, `POST ${BASE}/agreements/agreement-1/deactivate`)).toHaveLength(1));
    await waitFor(() => expect(callsTo(fetchMock, `POST ${BASE}/agreements/agreement-2/reactivate`)).toHaveLength(1));
  });
});

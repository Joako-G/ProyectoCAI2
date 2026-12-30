import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildDiscipline } from '../../disciplines/test/fixtures';
import { buildMember, jsonResponse } from '../../members/test/fixtures';
import { buildAgreement, buildRentalCharge, buildSpace, buildTenant } from '../../rentals/test/fixtures';
import { buildAccount, buildCharge, buildPayment, buildTrialClass } from '../test/fixtures';
import { PaymentsView } from './PaymentsView';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// A handler receives the request it is answering, so fakes can read that request's own body.
type Handler = (init?: RequestInit) => Response | Promise<Response>;

const failure = (status: number, message: string): Handler => () => jsonResponse({ error: 'error', message }, status);

const issued = buildPayment({ id: 'pay-2', receiptNumber: 8, paymentDate: '2026-10-26', lines: buildCharge().lines, total: 76000 });

/** Routes every request by `METHOD url`; a request nobody expects fails the test loudly. */
function stubApi(overrides: Record<string, Handler> = {}) {
  const routes: Record<string, Handler> = {
    'GET /api/members?search=30123456': () => jsonResponse([buildMember()]),
    'GET /api/disciplines': () => jsonResponse([buildDiscipline()]),
    'GET /api/payments/members/member-1/account': () => jsonResponse(buildAccount()),
    'GET /api/payments/members/member-1': () => jsonResponse([buildPayment()]),
    'POST /api/payments/preview': () => jsonResponse(buildCharge()),
    'POST /api/payments': () => jsonResponse(issued, 201),
    'POST /api/payments/pay-1/annul': () => jsonResponse(buildPayment({ annulment: { reason: 'Cobro duplicado', annulledBy: 'user-1', annulledAt: '2026-10-26T15:00:00.000Z' } })),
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

const bodyOf = (fetchMock: ReturnType<typeof stubApi>, key: string) =>
  JSON.parse(String(callsTo(fetchMock, key)[0]?.[1]?.body));

const ACCOUNT = 'GET /api/payments/members/member-1/account';
const HISTORY = 'GET /api/payments/members/member-1';

async function searchByDni(user: ReturnType<typeof userEvent.setup>, dni = '30123456') {
  await user.type(screen.getByLabelText('DNI del socio'), dni);
  await user.click(screen.getByRole('button', { name: 'Buscar' }));
}

async function openMember(props: { canCollect?: boolean; canAnnul?: boolean } = {}) {
  const user = userEvent.setup();
  render(<PaymentsView canCollect={props.canCollect ?? true} canAnnul={props.canAnnul ?? false} />);
  await searchByDni(user);
  await screen.findByRole('region', { name: 'Socio' });
  return user;
}

const formRegion = () => screen.getByRole('region', { name: 'Registrar cobro' });

async function previewAll(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(formRegion()).getByRole('button', { name: 'Calcular total' }));
  return screen.findByRole('table', { name: 'Detalle del cobro' });
}

describe('PaymentsView opened with a DNI', () => {
  it('searches that DNI by itself and shows the member, with no typing', async () => {
    const fetchMock = stubApi();
    render(<PaymentsView canCollect canAnnul={false} initialDni="30123456" />);

    const member = await screen.findByRole('region', { name: 'Socio' });
    expect(member).toHaveTextContent('Lucía Ríos');
    expect(screen.getByLabelText('DNI del socio')).toHaveValue('30123456');
    expect(callsTo(fetchMock, 'GET /api/members?search=30123456')).toHaveLength(1);
  });
});

describe('PaymentsView search', () => {
  it('shows the member, the standing and every owed concept with its discipline name after searching by DNI', async () => {
    const fetchMock = stubApi();
    await openMember();

    const member = screen.getByRole('region', { name: 'Socio' });
    expect(within(member).getByRole('heading', { name: 'Lucía Ríos' })).toBeInTheDocument();
    expect(member).toHaveTextContent('N° 0001');
    expect(member).toHaveTextContent('DNI 30123456');
    const account = await screen.findByRole('region', { name: 'Estado de cuenta' });
    expect(account).toHaveTextContent('Deudor');
    expect(account).toHaveTextContent('2 cuotas vencidas');
    const form = within(await screen.findByRole('region', { name: 'Registrar cobro' }));
    for (const name of ['Cuota social 09/2026', 'Cuota de Básquet 09/2026', 'Cuota social 10/2026', 'Cuota de Básquet 10/2026']) {
      expect(form.getByRole('checkbox', { name })).toBeChecked();
    }
    expect(form.getByRole('checkbox', { name: 'Inscripción (socio nuevo)' })).not.toBeChecked();
    expect(form.getByRole('checkbox', { name: 'Reposición de carnet' })).not.toBeChecked();
    expect(fetchMock).toHaveBeenCalledWith('/api/members?search=30123456', expect.anything());
  });

  it('tells the due month from the one about to fall due in the account header', async () => {
    stubApi({
      [ACCOUNT]: () => jsonResponse(buildAccount({ unpaidPeriodCount: 2, dueMonthCount: 1, upcoming: { period: '2026-10', dueDate: '2026-10-11' } })),
    });
    await openMember();

    const account = await screen.findByRole('region', { name: 'Estado de cuenta' });
    expect(account).toHaveTextContent('1 cuota vencida · 1 por vencer (vence el 11/10/2026)');
    expect(account).not.toHaveTextContent('adeudad');
  });

  it('says al día with only the upcoming month in the account header', async () => {
    stubApi({
      [ACCOUNT]: () => jsonResponse(buildAccount({ standing: 'up_to_date', unpaidPeriodCount: 1, dueMonthCount: 0, upcoming: { period: '2026-10', dueDate: '2026-10-11' } })),
    });
    await openMember();

    expect(await screen.findByRole('region', { name: 'Estado de cuenta' })).toHaveTextContent('Al día · 1 por vencer (vence el 11/10/2026)');
  });

  it('does not search for a blank DNI', async () => {
    const fetchMock = stubApi();
    render(<PaymentsView canCollect canAnnul={false} />);

    expect(screen.getByRole('button', { name: 'Buscar' })).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says when no member matches', async () => {
    stubApi({ 'GET /api/members?search=999': () => jsonResponse([]) });
    const user = userEvent.setup();
    render(<PaymentsView canCollect canAnnul={false} />);
    await searchByDni(user, '999');

    expect(await screen.findByText('No se encontró ningún socio con ese DNI.')).toBeInTheDocument();
  });

  it('lets the user choose among several matches', async () => {
    stubApi({ 'GET /api/members?search=3012': () => jsonResponse([buildMember(), buildMember({ id: 'member-2', memberNumber: '0002', firstName: 'Ana', lastName: 'Paz', dni: '30123999' })]) });
    const user = userEvent.setup();
    render(<PaymentsView canCollect canAnnul={false} />);
    await searchByDni(user, '3012');

    expect(screen.queryByRole('region', { name: 'Socio' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /Lucía Ríos/ }));
    expect(await screen.findByRole('region', { name: 'Socio' })).toHaveTextContent('Lucía Ríos');
  });

  it('shows a Spanish error when the search fails, never the backend text', async () => {
    stubApi({ 'GET /api/members?search=30123456': failure(500, 'Internal failure') });
    const user = userEvent.setup();
    render(<PaymentsView canCollect canAnnul={false} />);
    await searchByDni(user);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('El servidor no pudo completar la consulta.');
    expect(alert).not.toHaveTextContent('Internal failure');
  });
});

describe('PaymentsView account states', () => {
  it('shows a loading state while the account is read', async () => {
    let release: () => void = () => {};
    stubApi({
      'GET /api/payments/members/member-1/account': () => new Promise<Response>((resolve) => { release = () => resolve(jsonResponse(buildAccount())); }),
    });
    const user = userEvent.setup();
    render(<PaymentsView canCollect canAnnul={false} />);
    await searchByDni(user);

    expect(await screen.findByRole('status')).toHaveTextContent('Cargando cuenta…');
    release();
    expect(await screen.findByRole('region', { name: 'Registrar cobro' })).toBeInTheDocument();
  });

  it('shows an error with a retry when the account cannot be read', async () => {
    let attempts = 0;
    stubApi({ [ACCOUNT]: () => (++attempts === 1 ? failure(500, 'Boom')() : jsonResponse(buildAccount())) });
    const user = userEvent.setup();
    render(<PaymentsView canCollect canAnnul={false} />);
    await searchByDni(user);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No se pudo cargar la cuenta del socio.');
    expect(alert).not.toHaveTextContent('Boom');
    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('region', { name: 'Registrar cobro' })).toBeInTheDocument();
  });

  it('shows an up-to-date member with nothing owed and an empty history', async () => {
    stubApi({
      [ACCOUNT]: () => jsonResponse(buildAccount({ standing: 'up_to_date', unpaidPeriodCount: 0, owed: [] })),
      [HISTORY]: () => jsonResponse([]),
    });
    await openMember();

    expect(await screen.findByRole('region', { name: 'Estado de cuenta' })).toHaveTextContent('Al día');
    expect(screen.getByText('No hay conceptos adeudados.')).toBeInTheDocument();
    expect(screen.getByText('Todavía no hay pagos registrados.')).toBeInTheDocument();
    expect(within(formRegion()).getByRole('button', { name: 'Calcular total' })).toBeDisabled();
  });

  it('does not offer the enrollment to a member who already paid it', async () => {
    stubApi({
      [ACCOUNT]: () => jsonResponse(buildAccount({ standing: 'up_to_date', unpaidPeriodCount: 0, owed: [], enrollmentAvailable: false })),
    });
    await openMember();

    await screen.findByRole('region', { name: 'Registrar cobro' });
    expect(within(formRegion()).queryByRole('checkbox', { name: 'Inscripción (socio nuevo)' })).not.toBeInTheDocument();
    expect(within(formRegion()).getByRole('checkbox', { name: 'Reposición de carnet' })).toBeInTheDocument();
  });

  it('tells a deregistered member who still owes to pay the old debt first, with the re-registration disabled', async () => {
    stubApi({
      [ACCOUNT]: () => jsonResponse(buildAccount({ standing: 'deregistered', enrollmentAvailable: false })),
    });
    await openMember();

    await screen.findByRole('region', { name: 'Registrar cobro' });
    expect(within(formRegion()).getByText('Está dado de baja. Primero debe pagar la deuda anterior; después puede reinscribirse.')).toBeInTheDocument();
    expect(within(formRegion()).getByRole('checkbox', { name: 'Inscripción (socio nuevo)' })).toBeDisabled();
  });

  it('does not show the old-debt message to a member who is not deregistered or may enroll', async () => {
    stubApi({ [ACCOUNT]: () => jsonResponse(buildAccount({ standing: 'debtor', enrollmentAvailable: false })) });
    await openMember();
    await screen.findByRole('region', { name: 'Registrar cobro' });
    expect(within(formRegion()).queryByText(/Primero debe pagar la deuda anterior/)).not.toBeInTheDocument();
  });

  it('re-registers a deregistered member whose debt is paid as a first-time member, with the offered month', async () => {
    const reregistration = {
      period: '2026-11',
      concepts: [{ kind: 'socialFee' as const, period: '2026-11' }, { kind: 'activityFee' as const, period: '2026-11', disciplineId: 'disc-1' }],
    };
    const fetchMock = stubApi({
      [ACCOUNT]: () => jsonResponse(buildAccount({ standing: 'deregistered', unpaidPeriodCount: 0, owed: [], enrollmentAvailable: true, reregistration })),
    });
    const user = await openMember();

    const form = within(await screen.findByRole('region', { name: 'Registrar cobro' }));
    expect(form.queryByText(/Primero debe pagar la deuda anterior/)).not.toBeInTheDocument();
    expect(form.getByRole('checkbox', { name: 'Inscripción (socio nuevo)' })).toBeChecked();
    expect(form.getByRole('checkbox', { name: 'Cuota social 11/2026' })).toBeChecked();
    await user.click(form.getByRole('button', { name: 'Calcular total' }));
    await screen.findByRole('table', { name: 'Detalle del cobro' });
    expect(bodyOf(fetchMock, 'POST /api/payments/preview')).toEqual({
      memberId: 'member-1',
      concepts: [...reregistration.concepts, { kind: 'enrollment' }],
      registration: {},
    });
  });

  it('ticks the enrollment alone when the month they come back in was already paid', async () => {
    stubApi({ [ACCOUNT]: () => jsonResponse(buildAccount({ standing: 'deregistered', unpaidPeriodCount: 0, owed: [], enrollmentAvailable: true })) });
    await openMember();
    await screen.findByRole('region', { name: 'Registrar cobro' });
    expect(within(formRegion()).getByRole('checkbox', { name: 'Inscripción (socio nuevo)' })).toBeChecked();
  });

  it('shows the server explanation when the re-registration is refused anyway', async () => {
    stubApi({
      [ACCOUNT]: () => jsonResponse(buildAccount({ standing: 'up_to_date', unpaidPeriodCount: 0, owed: [], enrollmentAvailable: true })),
      'POST /api/payments/preview': failure(409, 'Pay the previous debt first: a deregistered member must settle the old months before registering again'),
    });
    const user = await openMember();
    await screen.findByRole('region', { name: 'Registrar cobro' });
    await user.click(within(formRegion()).getByRole('checkbox', { name: 'Inscripción (socio nuevo)' }));
    await user.click(within(formRegion()).getByRole('button', { name: 'Calcular total' }));

    expect(await within(formRegion()).findByRole('alert')).toHaveTextContent('Está dado de baja. Primero debe pagar la deuda anterior; después puede reinscribirse.');
  });

  it('offers next month as an unselected advance only when the server sends it', async () => {
    const advance = {
      period: '2026-11',
      concepts: [{ kind: 'socialFee' as const, period: '2026-11' }, { kind: 'activityFee' as const, period: '2026-11', disciplineId: 'disc-1' }],
    };
    const fetchMock = stubApi({
      [ACCOUNT]: () => jsonResponse(buildAccount({ standing: 'up_to_date', unpaidPeriodCount: 0, owed: [], enrollmentAvailable: false, advance })),
    });
    const user = await openMember();

    const group = await within(formRegion()).findByRole('group', { name: /Pago adelantado/ });
    const boxes = within(group).getAllByRole('checkbox');
    expect(boxes).toHaveLength(2);
    boxes.forEach((box) => expect(box).not.toBeChecked());

    await user.click(boxes[0]!);
    await user.click(within(formRegion()).getByRole('button', { name: 'Calcular total' }));
    await screen.findByRole('table', { name: 'Detalle del cobro' });
    expect(bodyOf(fetchMock, 'POST /api/payments/preview').concepts).toEqual([{ kind: 'socialFee', period: '2026-11' }]);
  });

  it('blocks an inactive member: it cannot pay and no form is offered', async () => {
    stubApi({
      'GET /api/members?search=30123456': () => jsonResponse([buildMember({ status: 'inactive' })]),
      [ACCOUNT]: () => jsonResponse(buildAccount({ standing: 'deregistered', unpaidPeriodCount: 4 })),
    });
    await openMember();

    expect(await screen.findByRole('region', { name: 'Estado de cuenta' })).toHaveTextContent('Dado de baja');
    expect(screen.getByText('Este socio está dado de baja: no puede registrar pagos.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Registrar cobro' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Calcular total' })).not.toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Historial de pagos' })).toBeInTheDocument();
  });
});

describe('PaymentsView collecting', () => {
  it('shows the itemized charge with surcharge lines and the total before anything is registered', async () => {
    const fetchMock = stubApi();
    const user = await openMember();
    await screen.findByRole('region', { name: 'Registrar cobro' });

    const table = await previewAll(user);

    expect(within(table).getByText('Recargo por pago tardío de Básquet 09/2026')).toBeInTheDocument();
    expect(within(table).getAllByRole('row').map((row) => row.textContent)).toContain('Cuota social 09/2026$ 15.000');
    expect(table).toHaveTextContent('Total$ 76.000');
    expect(bodyOf(fetchMock, 'POST /api/payments/preview')).toEqual({
      memberId: 'member-1',
      concepts: buildAccount().owed.flatMap((entry) => entry.concepts),
    });
    expect(callsTo(fetchMock, 'POST /api/payments')).toHaveLength(0);
    expect(within(formRegion()).getByRole('button', { name: 'Confirmar cobro' })).toBeDisabled();
  });

  it('drops the preview when the selection changes, so a stale total can never be confirmed', async () => {
    stubApi();
    const user = await openMember();
    await screen.findByRole('region', { name: 'Registrar cobro' });
    await previewAll(user);

    await user.click(within(formRegion()).getByRole('checkbox', { name: 'Cuota social 10/2026' }));

    expect(screen.queryByRole('table', { name: 'Detalle del cobro' })).not.toBeInTheDocument();
  });

  it('registers with only what is being paid, never an amount, and shows the printable receipt', async () => {
    const fetchMock = stubApi();
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    const user = await openMember();
    await screen.findByRole('region', { name: 'Registrar cobro' });
    await previewAll(user);

    await user.click(within(formRegion()).getByRole('radio', { name: 'Efectivo' }));
    await user.click(within(formRegion()).getByRole('button', { name: 'Confirmar cobro' }));

    const receipt = await screen.findByRole('region', { name: 'Comprobante' });
    expect(receipt).toHaveTextContent('Comprobante N° 8');
    expect(receipt).toHaveTextContent('26/10/2026');
    expect(receipt).toHaveTextContent('Lucía Ríos');
    expect(receipt).toHaveTextContent('Efectivo');
    expect(receipt).toHaveTextContent('Recargo por pago tardío de Básquet 09/2026');
    expect(receipt).toHaveTextContent('Total$ 76.000');
    const sent = bodyOf(fetchMock, 'POST /api/payments');
    expect(sent).toEqual({ memberId: 'member-1', concepts: buildAccount().owed.flatMap((entry) => entry.concepts), method: 'cash', requestId: expect.stringMatching(/^.{8,100}$/) });
    expect(String(callsTo(fetchMock, 'POST /api/payments')[0][1]?.body)).not.toMatch(/amount|total/i);
    expect(callsTo(fetchMock, ACCOUNT)).toHaveLength(2);
    expect(callsTo(fetchMock, HISTORY)).toHaveLength(2);

    await user.click(within(receipt).getByRole('button', { name: 'Imprimir' }));
    expect(print).toHaveBeenCalledTimes(1);
    expect(within(receipt).getByRole('link', { name: 'Descargar PDF' })).toHaveAttribute('href', expect.stringMatching(/^\/api\/payments\/[^/]+\/receipt\.pdf$/));
  });

  it('adds the registration and the carnet replacement only when explicitly ticked', async () => {
    const fetchMock = stubApi();
    const user = await openMember();
    await screen.findByRole('region', { name: 'Registrar cobro' });

    await user.click(within(formRegion()).getByRole('checkbox', { name: 'Inscripción (socio nuevo)' }));
    await user.click(within(formRegion()).getByRole('checkbox', { name: 'Reposición de carnet' }));
    await previewAll(user);
    await user.click(within(formRegion()).getByRole('radio', { name: 'QR' }));
    await user.click(within(formRegion()).getByRole('button', { name: 'Confirmar cobro' }));
    await screen.findByRole('region', { name: 'Comprobante' });

    const owed = buildAccount().owed.flatMap((entry) => entry.concepts);
    const expected = { memberId: 'member-1', concepts: [...owed, { kind: 'enrollment' }, { kind: 'carnetReplacement' }], registration: {} };
    expect(bodyOf(fetchMock, 'POST /api/payments/preview')).toEqual(expected);
    expect(bodyOf(fetchMock, 'POST /api/payments')).toEqual({ ...expected, method: 'qr', requestId: expect.stringMatching(/^.{8,100}$/) });
  });

  it('explains an already paid concept in Spanish and re-reads the account', async () => {
    let reads = 0;
    const fetchMock = stubApi({
      [ACCOUNT]: () => jsonResponse(++reads === 1 ? buildAccount() : buildAccount({ unpaidPeriodCount: 1, owed: [buildAccount().owed[1]] })),
      'POST /api/payments': failure(409, 'Already paid: socialFee:2026-09'),
    });
    const user = await openMember();
    await screen.findByRole('region', { name: 'Registrar cobro' });
    await previewAll(user);
    await user.click(within(formRegion()).getByRole('radio', { name: 'Débito' }));
    await user.click(within(formRegion()).getByRole('button', { name: 'Confirmar cobro' }));

    const alert = await within(formRegion()).findByRole('alert');
    expect(alert).toHaveTextContent('Alguno de los conceptos ya está pagado.');
    expect(alert).not.toHaveTextContent('Already paid');
    expect(screen.queryByRole('region', { name: 'Comprobante' })).not.toBeInTheDocument();
    expect(callsTo(fetchMock, ACCOUNT)).toHaveLength(2);
    expect(within(formRegion()).queryByRole('checkbox', { name: 'Cuota social 09/2026' })).not.toBeInTheDocument();
  });

  it('never claims a payment was saved when the connection failed, and re-reads the account', async () => {
    const fetchMock = stubApi({ 'POST /api/payments': () => { throw new TypeError('Failed to fetch'); } });
    const user = await openMember();
    await screen.findByRole('region', { name: 'Registrar cobro' });
    await previewAll(user);
    await user.click(within(formRegion()).getByRole('radio', { name: 'Efectivo' }));
    await user.click(within(formRegion()).getByRole('button', { name: 'Confirmar cobro' }));

    const alert = await within(formRegion()).findByRole('alert');
    expect(alert).toHaveTextContent('No se pudo conectar con el servidor.');
    expect(screen.queryByRole('region', { name: 'Comprobante' })).not.toBeInTheDocument();
    expect(callsTo(fetchMock, ACCOUNT)).toHaveLength(2);
  });

  it('keeps the receipt and says the payment was registered when only the re-read fails', async () => {
    let reads = 0;
    stubApi({ [ACCOUNT]: () => (++reads === 1 ? jsonResponse(buildAccount()) : failure(500, 'Boom')()) });
    const user = await openMember();
    await screen.findByRole('region', { name: 'Registrar cobro' });
    await previewAll(user);
    await user.click(within(formRegion()).getByRole('radio', { name: 'Efectivo' }));
    await user.click(within(formRegion()).getByRole('button', { name: 'Confirmar cobro' }));

    expect(await screen.findByRole('region', { name: 'Comprobante' })).toBeInTheDocument();
    expect(await screen.findByText('El pago se registró, pero no se pudo actualizar la cuenta. Reintentá para ver los datos al día.')).toBeInTheDocument();
  });

  it('offers no collecting controls without payments:collect but still lists what is owed', async () => {
    stubApi();
    await openMember({ canCollect: false });

    await screen.findByRole('region', { name: 'Estado de cuenta' });
    expect(screen.queryByRole('region', { name: 'Registrar cobro' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Conceptos adeudados' })).toHaveTextContent('Cuota de Básquet 09/2026');
  });
});

async function prepare(user: ReturnType<typeof userEvent.setup>, method = 'Efectivo') {
  await screen.findByRole('region', { name: 'Registrar cobro' });
  await previewAll(user);
  await user.click(within(formRegion()).getByRole('radio', { name: method }));
}

const confirm = (user: ReturnType<typeof userEvent.setup>) => user.click(within(formRegion()).getByRole('button', { name: 'Confirmar cobro' }));
const requestIds = (fetchMock: ReturnType<typeof stubApi>) =>
  callsTo(fetchMock, 'POST /api/payments').map(([, init]) => JSON.parse(String(init?.body)).requestId);

describe('PaymentsView idempotent registration', () => {
  const failFirst = () => {
    let attempts = 0;
    return () => { if (++attempts === 1) throw new TypeError('Failed to fetch'); return jsonResponse(issued, 201); };
  };

  it('keeps the same requestId when retrying after a network failure', async () => {
    const fetchMock = stubApi({ 'POST /api/payments': failFirst() });
    const user = await openMember();
    await prepare(user);
    await confirm(user);
    await within(formRegion()).findByRole('alert');

    await confirm(user);

    expect(await screen.findByRole('region', { name: 'Comprobante' })).toBeInTheDocument();
    const ids = requestIds(fetchMock);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });

  it('uses a new requestId when the selection changes after a failure', async () => {
    const fetchMock = stubApi({ 'POST /api/payments': failFirst() });
    const user = await openMember();
    await prepare(user);
    await confirm(user);
    await within(formRegion()).findByRole('alert');

    await user.click(within(formRegion()).getByRole('checkbox', { name: 'Cuota social 10/2026' }));
    await previewAll(user);
    await user.click(within(formRegion()).getByRole('radio', { name: 'Efectivo' }));
    await confirm(user);

    await screen.findByRole('region', { name: 'Comprobante' });
    const ids = requestIds(fetchMock);
    expect(ids[0]).not.toBe(ids[1]);
  });

  it('uses a new requestId for the next cobro after a confirmed one', async () => {
    const fetchMock = stubApi();
    const user = await openMember();
    await prepare(user);
    await confirm(user);
    await screen.findByRole('region', { name: 'Comprobante' });

    await user.click(within(formRegion()).getByRole('checkbox', { name: 'Reposición de carnet' }));
    await previewAll(user);
    await user.click(within(formRegion()).getByRole('radio', { name: 'Efectivo' }));
    await confirm(user);

    await waitFor(() => expect(requestIds(fetchMock)).toHaveLength(2));
    const ids = requestIds(fetchMock);
    expect(ids[0]).not.toBe(ids[1]);
  });

  it('disables every control while the registration is in flight and labels it correctly', async () => {
    let release: () => void = () => {};
    stubApi({ 'POST /api/payments': () => new Promise<Response>((resolve) => { release = () => resolve(jsonResponse(issued, 201)); }) });
    const user = await openMember();
    await prepare(user);
    await confirm(user);

    const form = within(formRegion());
    expect(await form.findByRole('button', { name: 'Registrando…' })).toBeDisabled();
    for (const control of [...form.getAllByRole('checkbox'), ...form.getAllByRole('radio'), form.getByRole('button', { name: 'Calcular total' })]) {
      expect(control).toBeDisabled();
    }
    release();
    expect(await screen.findByRole('region', { name: 'Comprobante' })).toBeInTheDocument();
  });

  it('re-reads the account after a 502 on register and shows generic Spanish copy', async () => {
    const fetchMock = stubApi({ 'POST /api/payments': failure(502, 'Bad gateway') });
    const user = await openMember();
    await prepare(user);
    await confirm(user);

    const alert = await within(formRegion()).findByRole('alert');
    expect(alert).toHaveTextContent('No se pudo completar la operación.');
    expect(alert).not.toHaveTextContent('Bad gateway');
    await waitFor(() => expect(callsTo(fetchMock, ACCOUNT)).toHaveLength(2));
    expect(callsTo(fetchMock, HISTORY)).toHaveLength(2);
  });

  it.each([
    ['a 502', () => failure(502, 'Bad gateway')()],
    ['a network error', () => { throw new TypeError('Failed to fetch'); }],
  ])('stores one payment when the response is lost (%s) and the operator confirms again after the form remounts', async (_name, lose) => {
    // Fake server that dedupes by requestId like the backend: the first POST is saved, then its answer is lost.
    // Only this fake server keeps the requestId next to the payment, to dedupe the way the backend does.
    type StoredPayment = ReturnType<typeof buildPayment> & { requestId: string };
    const stored: StoredPayment[] = [];
    let posts = 0;
    const fetchMock = stubApi({
      [HISTORY]: () => jsonResponse(stored),
      'POST /api/payments': (init) => {
        if (typeof init?.body !== 'string') throw new Error('The register request has no JSON body');
        const { requestId } = JSON.parse(init.body) as { requestId?: string };
        if (!requestId) throw new Error('The register request has no requestId');
        let payment = stored.find((entry) => entry.requestId === requestId);
        if (!payment) {
          payment = {
            ...buildPayment({ id: 'pay-carnet', receiptNumber: 9, paymentDate: '2026-10-26', lines: [{ kind: 'carnetReplacement', period: '2026-10', amount: 13000 }], total: 13000 }),
            requestId,
          };
          stored.push(payment);
        }
        return ++posts === 1 ? lose() : jsonResponse(payment, 201);
      },
      'POST /api/payments/preview': () => jsonResponse({ lines: [{ kind: 'carnetReplacement', period: '2026-10', amount: 13000 }], total: 13000 }),
    });
    const user = await openMember();
    await screen.findByRole('region', { name: 'Registrar cobro' });

    async function prepareCarnetOnly() {
      for (const name of ['Cuota social 09/2026', 'Cuota de Básquet 09/2026', 'Cuota social 10/2026', 'Cuota de Básquet 10/2026']) {
        const box = within(formRegion()).getByRole('checkbox', { name });
        if ((box as HTMLInputElement).checked) await user.click(box);
      }
      await user.click(within(formRegion()).getByRole('checkbox', { name: 'Reposición de carnet' }));
      await previewAll(user);
      await user.click(within(formRegion()).getByRole('radio', { name: 'Efectivo' }));
    }

    await prepareCarnetOnly();
    await confirm(user);
    await within(formRegion()).findByRole('alert');
    // The re-read shows the saved payment, so the form was rebuilt from scratch.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ver comprobante 9' })).toBeInTheDocument());
    expect(within(formRegion()).getByRole('checkbox', { name: 'Reposición de carnet' })).not.toBeChecked();

    await prepareCarnetOnly();
    await confirm(user);

    const receipt = await screen.findByRole('region', { name: 'Comprobante' });
    expect(receipt).toHaveTextContent('Comprobante N° 9');
    const ids = requestIds(fetchMock);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
    expect(stored).toHaveLength(1);
  });

  it('shows a neutral banner with a retry when the re-read after a failed write also fails', async () => {
    let reads = 0;
    const fetchMock = stubApi({
      [ACCOUNT]: () => (++reads === 2 ? failure(500, 'Boom')() : jsonResponse(buildAccount())),
      'POST /api/payments': () => { throw new TypeError('Failed to fetch'); },
    });
    const user = await openMember();
    await prepare(user);
    await confirm(user);

    const banner = await screen.findByText('No se pudo actualizar la cuenta con los datos del servidor. Reintentá para verlos al día.');
    expect(screen.queryByText(/se registró/)).not.toBeInTheDocument();
    await user.click(within(banner.parentElement as HTMLElement).getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(screen.queryByText(/No se pudo actualizar la cuenta/)).not.toBeInTheDocument());
    expect(callsTo(fetchMock, ACCOUNT).length).toBeGreaterThanOrEqual(3);
  });
});

describe('PaymentsView preview failures', () => {
  it('shows a Spanish alert when the preview fails', async () => {
    stubApi({ 'POST /api/payments/preview': failure(400, 'Unknown concept') });
    const user = await openMember();
    await screen.findByRole('region', { name: 'Registrar cobro' });
    await user.click(within(formRegion()).getByRole('button', { name: 'Calcular total' }));

    const alert = await within(formRegion()).findByRole('alert');
    expect(alert).toHaveTextContent('El servidor rechazó los datos.');
    expect(alert).not.toHaveTextContent('Unknown concept');
    expect(screen.queryByRole('table', { name: 'Detalle del cobro' })).not.toBeInTheDocument();
  });

  it('ignores a preview that answers after the selection changed', async () => {
    let release: () => void = () => {};
    const late = jsonResponse(buildCharge());
    stubApi({ 'POST /api/payments/preview': () => new Promise<Response>((resolve) => { release = () => resolve(late); }) });
    const user = await openMember();
    await screen.findByRole('region', { name: 'Registrar cobro' });
    await user.click(within(formRegion()).getByRole('button', { name: 'Calcular total' }));
    expect(await within(formRegion()).findByRole('button', { name: 'Calculando…' })).toBeDisabled();

    await user.click(within(formRegion()).getByRole('checkbox', { name: 'Cuota social 10/2026' }));
    expect(within(formRegion()).getByRole('button', { name: 'Calcular total' })).toBeEnabled();
    release();
    // Observable signal: the client has read the late response body. Flushing the queued work that follows
    // it, the stale answer must not have produced a preview.
    await waitFor(() => expect(late.bodyUsed).toBe(true));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    expect(screen.queryByRole('table', { name: 'Detalle del cobro' })).not.toBeInTheDocument();
    expect(within(formRegion()).getByRole('button', { name: 'Calcular total' })).toBeEnabled();
  });
});

describe('PaymentsView history and annulment', () => {
  const annulledHistory = [buildPayment({ annulment: { reason: 'Cobro duplicado', annulledBy: 'user-1', annulledAt: '2026-10-26T15:00:00.000Z' } })];

  it('lists each payment with receipt, date, total, method and status', async () => {
    stubApi({ [HISTORY]: () => jsonResponse([buildPayment(), buildPayment({ id: 'pay-0', receiptNumber: 3, method: 'transfer', total: 9000, annulment: { reason: 'x', annulledBy: 'u', annulledAt: '2026-08-21T10:00:00.000Z' } })]) });
    await openMember();

    const rows = within(await screen.findByRole('region', { name: 'Historial de pagos' })).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell').slice(0, 5).map((cell) => cell.textContent))).toEqual([
      ['7', '20/08/2026', '$ 15.000', 'Efectivo', 'Vigente'],
      ['3', '20/08/2026', '$ 9.000', 'Transferencia', 'Anulado'],
    ]);
  });

  it('shows Anular only with payments:annul and never on an annulled payment', async () => {
    stubApi({ [HISTORY]: () => jsonResponse([buildPayment(), buildPayment({ id: 'pay-0', receiptNumber: 3, annulment: { reason: 'x', annulledBy: 'u', annulledAt: '2026-08-21T10:00:00.000Z' } })]) });
    const first = render(<PaymentsView canCollect canAnnul={false} />);
    await searchByDni(userEvent.setup());
    await screen.findByRole('region', { name: 'Historial de pagos' });
    expect(screen.queryByRole('button', { name: /Anular/ })).not.toBeInTheDocument();
    first.unmount();

    render(<PaymentsView canCollect canAnnul />);
    await searchByDni(userEvent.setup());
    expect(await screen.findByRole('button', { name: 'Anular comprobante 7' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Anular comprobante 3' })).not.toBeInTheDocument();
  });

  it('requires a reason, then annuls and refreshes the account and the history', async () => {
    let reads = 0;
    const fetchMock = stubApi({ [HISTORY]: () => jsonResponse(++reads === 1 ? [buildPayment()] : annulledHistory) });
    const user = await openMember({ canAnnul: true });
    await user.click(await screen.findByRole('button', { name: 'Anular comprobante 7' }));

    await user.click(screen.getByRole('button', { name: 'Confirmar anulación' }));
    expect(await screen.findByText('Indique el motivo de la anulación.')).toBeInTheDocument();
    expect(callsTo(fetchMock, 'POST /api/payments/pay-1/annul')).toHaveLength(0);

    await user.type(screen.getByLabelText('Motivo de la anulación'), '  Cobro duplicado ');
    await user.click(screen.getByRole('button', { name: 'Confirmar anulación' }));

    expect(await screen.findByText('Anulado')).toBeInTheDocument();
    expect(bodyOf(fetchMock, 'POST /api/payments/pay-1/annul')).toEqual({ reason: 'Cobro duplicado' });
    expect(callsTo(fetchMock, ACCOUNT)).toHaveLength(2);
    expect(callsTo(fetchMock, HISTORY)).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Anular comprobante 7' })).not.toBeInTheDocument();
  });

  it('explains in Spanish that a payment was already annulled and re-reads', async () => {
    const fetchMock = stubApi({ 'POST /api/payments/pay-1/annul': failure(409, 'Payment is already annulled') });
    const user = await openMember({ canAnnul: true });
    await user.click(await screen.findByRole('button', { name: 'Anular comprobante 7' }));
    await user.type(screen.getByLabelText('Motivo de la anulación'), 'Error');
    await user.click(screen.getByRole('button', { name: 'Confirmar anulación' }));

    const alert = await within(screen.getByRole('region', { name: 'Historial de pagos' })).findByRole('alert');
    expect(alert).toHaveTextContent('El pago ya estaba anulado.');
    expect(alert).not.toHaveTextContent('already annulled');
    expect(callsTo(fetchMock, HISTORY)).toHaveLength(2);
  });

  it('opens the receipt of a past payment so it can be printed again', async () => {
    stubApi();
    const user = await openMember();
    await user.click(await screen.findByRole('button', { name: 'Ver comprobante 7' }));

    expect(await screen.findByRole('region', { name: 'Comprobante' })).toHaveTextContent('Comprobante N° 7');
  });

  it('shows the receipt in a pop-up that closes with Escape', async () => {
    stubApi();
    const user = await openMember();
    await user.click(await screen.findByRole('button', { name: 'Ver comprobante 7' }));

    const dialog = await screen.findByRole('dialog', { name: 'Comprobante de pago' });
    expect(within(dialog).getByRole('region', { name: 'Comprobante' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('PaymentsView months without activity', () => {
  const PAUSES = 'POST /api/payments/members/member-1/activity-pauses';
  const UNDO = 'DELETE /api/payments/members/member-1/activity-pauses/disc-1?period=2026-10';
  const UNDO_SEPTEMBER = 'DELETE /api/payments/members/member-1/activity-pauses/disc-1?period=2026-09';
  const section = () => screen.getByRole('region', { name: 'Sin actividad' });
  const hidden = () => expect(screen.queryByRole('region', { name: 'Sin actividad' })).not.toBeInTheDocument();

  // The account as the server shows it once the Básquet fee of the current month is marked: that fee is not owed any more.
  const marked = () => buildAccount({
    owed: [
      { period: '2026-09', concepts: [{ kind: 'socialFee', period: '2026-09' }, { kind: 'activityFee', period: '2026-09', disciplineId: 'disc-1' }] },
      { period: '2026-10', concepts: [{ kind: 'socialFee', period: '2026-10' }] },
    ],
    activityPauses: [{ disciplineId: 'disc-1', period: '2026-10', markedOn: '2026-10-26' }],
  });

  // The secretary is told of the absence at the counter, so every owed month is offered, not only the running one.
  it('offers the action for every owed activity fee, the oldest month first', async () => {
    stubApi();
    await openMember();

    const buttons = within(section()).getAllByRole('button');
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Sin actividad en 09/2026: Básquet',
      'Sin actividad este mes: Básquet',
    ]);
    expect(buttons[1]).toHaveTextContent('Sin actividad este mes');
    expect(within(section()).getByText('Cuota de Básquet 09/2026')).toBeInTheDocument();
    expect(within(section()).getByText('Cuota de Básquet 10/2026')).toBeInTheDocument();
  });

  it('marks a past owed month, naming that month and not today, and shows it as marked', async () => {
    let current = buildAccount();
    const fetchMock = stubApi({
      [ACCOUNT]: () => jsonResponse(current),
      [PAUSES]: () => {
        current = buildAccount({
          owed: [
            { period: '2026-09', concepts: [{ kind: 'socialFee', period: '2026-09' }] },
            { period: '2026-10', concepts: [{ kind: 'socialFee', period: '2026-10' }, { kind: 'activityFee', period: '2026-10', disciplineId: 'disc-1' }] },
          ],
          activityPauses: [{ disciplineId: 'disc-1', period: '2026-09', markedOn: '2026-10-26' }],
        });
        return jsonResponse({ id: 'p2', memberId: 'member-1', disciplineId: 'disc-1', period: '2026-09', markedBy: 'user-1', markedAt: '2026-10-26T15:00:00.000Z' }, 201);
      },
    });
    const user = await openMember();

    await user.click(within(section()).getByRole('button', { name: 'Sin actividad en 09/2026: Básquet' }));
    await user.click(within(section()).getByRole('button', { name: 'Confirmar' }));

    expect(bodyOf(fetchMock, PAUSES)).toEqual({ disciplineId: 'disc-1', period: '2026-09' });
    expect(await within(section()).findByText('Sin actividad (09/2026)')).toBeInTheDocument();
    // September keeps its social fee in the collecting form; only its activity fee is gone.
    expect(within(formRegion()).queryByRole('checkbox', { name: 'Cuota de Básquet 09/2026' })).not.toBeInTheDocument();
    expect(within(formRegion()).getByRole('checkbox', { name: 'Cuota social 09/2026' })).toBeInTheDocument();
  });

  it('undoes a past month\'s mark, naming that month', async () => {
    let current = buildAccount({
      owed: [{ period: '2026-09', concepts: [{ kind: 'socialFee', period: '2026-09' }] }],
      activityPauses: [{ disciplineId: 'disc-1', period: '2026-09', markedOn: '2026-10-26' }],
    });
    const fetchMock = stubApi({
      [ACCOUNT]: () => jsonResponse(current),
      [UNDO_SEPTEMBER]: () => {
        current = buildAccount();
        return new Response(null, { status: 204 });
      },
    });
    const user = await openMember();

    await user.click(within(section()).getByRole('button', { name: 'Deshacer sin actividad en 09/2026: Básquet' }));

    expect(await within(section()).findByRole('button', { name: 'Sin actividad en 09/2026: Básquet' })).toBeInTheDocument();
    expect(callsTo(fetchMock, UNDO_SEPTEMBER)).toHaveLength(1);
  });

  it('asks for confirmation, and cancelling writes nothing', async () => {
    const fetchMock = stubApi();
    const user = await openMember();

    await user.click(within(section()).getByRole('button', { name: 'Sin actividad este mes: Básquet' }));
    const dialog = within(section()).getByRole('alertdialog', { name: 'Confirmar sin actividad' });
    expect(dialog).toHaveTextContent('Básquet');
    expect(dialog).toHaveTextContent('solo la cuota social');
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

    expect(within(section()).queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(callsTo(fetchMock, PAUSES)).toHaveLength(0);
  });

  it('marks the month after confirming, re-reads the account and shows the label with Deshacer', async () => {
    let current = buildAccount();
    const fetchMock = stubApi({
      [ACCOUNT]: () => jsonResponse(current),
      [PAUSES]: () => {
        current = marked();
        return jsonResponse({ id: 'p1', memberId: 'member-1', disciplineId: 'disc-1', period: '2026-10', markedBy: 'user-1', markedAt: '2026-10-26T15:00:00.000Z' }, 201);
      },
    });
    const user = await openMember();

    await user.click(within(section()).getByRole('button', { name: 'Sin actividad este mes: Básquet' }));
    await user.click(within(section()).getByRole('button', { name: 'Confirmar' }));

    expect(await within(section()).findByText('Sin actividad (mes actual)')).toBeInTheDocument();
    expect(bodyOf(fetchMock, PAUSES)).toEqual({ disciplineId: 'disc-1', period: '2026-10' });
    expect(callsTo(fetchMock, ACCOUNT)).toHaveLength(2);
    expect(within(section()).getByRole('button', { name: 'Deshacer sin actividad este mes: Básquet' })).toHaveTextContent('Deshacer');
    // The fee left the collecting form: only the social fee of October remains there.
    expect(within(formRegion()).queryByRole('checkbox', { name: 'Cuota de Básquet 10/2026' })).not.toBeInTheDocument();
    expect(within(formRegion()).getByRole('checkbox', { name: 'Cuota social 10/2026' })).toBeInTheDocument();
  });

  it('undoes a mark and brings the fee back', async () => {
    let current = marked();
    const fetchMock = stubApi({
      [ACCOUNT]: () => jsonResponse(current),
      [UNDO]: () => {
        current = buildAccount();
        return new Response(null, { status: 204 });
      },
    });
    const user = await openMember();

    expect(within(section()).getByText('Sin actividad (mes actual)')).toBeInTheDocument();
    await user.click(within(section()).getByRole('button', { name: 'Deshacer sin actividad este mes: Básquet' }));

    expect(await within(section()).findByRole('button', { name: 'Sin actividad este mes: Básquet' })).toBeInTheDocument();
    expect(callsTo(fetchMock, UNDO)).toHaveLength(1);
    expect(within(section()).queryByText('Sin actividad (mes actual)')).not.toBeInTheDocument();
    expect(within(formRegion()).getByRole('checkbox', { name: 'Cuota de Básquet 10/2026' })).toBeInTheDocument();
  });

  it('shows a refusal in Spanish, never the backend text, and re-reads the account', async () => {
    const fetchMock = stubApi({ [PAUSES]: failure(409, 'The activity fee of that month is already paid') });
    const user = await openMember();

    await user.click(within(section()).getByRole('button', { name: 'Sin actividad este mes: Básquet' }));
    await user.click(within(section()).getByRole('button', { name: 'Confirmar' }));

    const alert = await within(section()).findByRole('alert');
    expect(alert).toHaveTextContent('La cuota de actividad de ese mes ya está pagada: no se puede marcar sin actividad.');
    expect(alert).not.toHaveTextContent('already paid');
    await waitFor(() => expect(callsTo(fetchMock, ACCOUNT)).toHaveLength(2));
  });

  it('is hidden for a deregistered member', async () => {
    stubApi({ [ACCOUNT]: () => jsonResponse(buildAccount({ standing: 'deregistered', enrollmentAvailable: false })) });
    await openMember();
    hidden();
  });

  it('is hidden for a user who cannot collect', async () => {
    stubApi();
    await openMember({ canCollect: false });
    hidden();
  });

  it('is hidden for an inactive member', async () => {
    stubApi({ 'GET /api/members?search=30123456': () => jsonResponse([buildMember({ status: 'inactive' })]) });
    await openMember();
    hidden();
  });

  // Undoing resurrects the fee, so a member who has settled that month must not be reachable from this screen.
  it('drops a mark whose month is settled, leaving nothing to undo', async () => {
    stubApi({
      [ACCOUNT]: () => jsonResponse(buildAccount({
        standing: 'up_to_date',
        owed: [],
        unpaidPeriodCount: 0,
        dueMonthCount: 0,
        activityPauses: [{ disciplineId: 'disc-1', period: '2026-09', markedOn: '2026-09-20' }],
      })),
    });
    await openMember();
    hidden();
  });

  // The grace: a mark can settle its own month on the spot, and a mis-click then has to stay fixable that day.
  it('keeps the undo on the day the mark was made, even with the month settled', async () => {
    stubApi({
      [ACCOUNT]: () => jsonResponse(buildAccount({
        standing: 'up_to_date',
        owed: [],
        unpaidPeriodCount: 0,
        dueMonthCount: 0,
        activityPauses: [{ disciplineId: 'disc-1', period: '2026-09', markedOn: '2026-10-26' }],
      })),
    });
    await openMember();
    expect(within(section()).getByRole('button', { name: 'Deshacer sin actividad en 09/2026: Básquet' })).toBeInTheDocument();
  });

  it('keeps the undo while its month still owes something', async () => {
    stubApi({
      [ACCOUNT]: () => jsonResponse(buildAccount({
        owed: [{ period: '2026-09', concepts: [{ kind: 'socialFee', period: '2026-09' }] }],
        unpaidPeriodCount: 1,
        activityPauses: [{ disciplineId: 'disc-1', period: '2026-09', markedOn: '2026-09-20' }],
      })),
    });
    await openMember();
    expect(within(section()).getByRole('button', { name: 'Deshacer sin actividad en 09/2026: Básquet' })).toBeInTheDocument();
  });

  it('is hidden when no owed month has an activity fee and nothing is marked', async () => {
    stubApi({
      [ACCOUNT]: () => jsonResponse(buildAccount({
        owed: [{ period: '2026-09', concepts: [{ kind: 'socialFee', period: '2026-09' }] }],
        unpaidPeriodCount: 1,
      })),
    });
    await openMember();
    hidden();
  });
});

describe('PaymentsView trial classes', () => {
  const trialApi = {
    'GET /api/payments/trial-classes': () => jsonResponse([buildTrialClass()]),
    'GET /api/disciplines': () => jsonResponse([buildDiscipline({ trialClassPrice: 3000 })]),
  };
  const trialForm = () => screen.getByRole('region', { name: 'Cobrar clase de prueba' });

  it('opens the charge from the notice of an unknown DNI with that DNI already typed', async () => {
    stubApi({ 'GET /api/members?search=28123456': () => jsonResponse([]), ...trialApi });
    const user = userEvent.setup();
    render(<PaymentsView canCollect canAnnul={false} />);
    await searchByDni(user, '28123456');
    await user.click(await screen.findByRole('button', { name: 'Cobrar clase de prueba a este DNI' }));

    expect(screen.getByRole('tab', { name: 'Clases de prueba' })).toHaveAttribute('aria-selected', 'true');
    expect(await within(trialForm()).findByLabelText('DNI')).toHaveValue('28123456');
    expect(within(trialForm()).getByLabelText('Nombre')).toHaveValue('');
  });

  it('offers a member who is found a trial class in another discipline, with the name filled in', async () => {
    stubApi(trialApi);
    const user = userEvent.setup();
    await openMember();
    await user.click(screen.getByRole('button', { name: 'Cobrar clase de prueba a este socio' }));

    expect(await within(trialForm()).findByLabelText('DNI')).toHaveValue('30123456');
    expect(within(trialForm()).getByLabelText('Nombre')).toHaveValue('Lucía');
    expect(within(trialForm()).getByLabelText('Apellido')).toHaveValue('Ríos');
  });

  it('does not offer to charge a trial class without payments:collect, but still shows the history tab', async () => {
    stubApi({ 'GET /api/members?search=999': () => jsonResponse([]), ...trialApi });
    const user = userEvent.setup();
    render(<PaymentsView canCollect={false} canAnnul={false} />);
    await searchByDni(user, '999');
    await screen.findByText('No se encontró ningún socio con ese DNI.');
    expect(screen.queryByRole('button', { name: 'Cobrar clase de prueba a este DNI' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Clases de prueba' }));
    expect(await screen.findByText('Nora Díaz')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Cobrar clase de prueba' })).not.toBeInTheDocument();
  });

  it('goes back to the member search keeping what was found', async () => {
    stubApi(trialApi);
    const user = userEvent.setup();
    await openMember();
    await user.click(screen.getByRole('tab', { name: 'Clases de prueba' }));
    await user.click(screen.getByRole('tab', { name: 'Cobros a socios' }));

    expect(await screen.findByRole('region', { name: 'Socio' })).toHaveTextContent('Lucía Ríos');
  });
});

describe('PaymentsView rentals by transfer', () => {
  const RENTALS = '/api/rentals';
  const rentalsApi = {
    [`GET ${RENTALS}/spaces`]: () => jsonResponse([buildSpace()]),
    [`GET ${RENTALS}/tenants`]: () => jsonResponse([buildTenant()]),
    [`GET ${RENTALS}/agreements`]: () => jsonResponse([buildAgreement()]),
  };
  const rentalForm = () => screen.getByRole('region', { name: 'Cobrar alquiler por transferencia' });

  beforeEach(() => {
    // Only the clock is faked: it decides the current month and the latest transfer date.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 15, 12, 0, 0));
  });

  afterEach(() => vi.useRealTimers());

  function renderRentals(props: { canCollect?: boolean } = {}) {
    render(<MemoryRouter><PaymentsView canCollect={props.canCollect ?? true} canAnnul={false} /></MemoryRouter>);
    return userEvent.setup();
  }

  it('adds a third tab, Alquileres, after the trial classes', async () => {
    stubApi(rentalsApi);
    renderRentals();

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Cobros a socios', 'Clases de prueba', 'Alquileres']);
  });

  it('opens the rental charge with the method fixed to a transfer and its reference and date fields, and links to Alquileres', async () => {
    stubApi(rentalsApi);
    const user = renderRentals();
    await user.click(screen.getByRole('tab', { name: 'Alquileres' }));

    expect(screen.getByRole('tab', { name: 'Alquileres' })).toHaveAttribute('aria-selected', 'true');
    await within(rentalForm()).findByRole('option', { name: 'Café del Club' });
    expect(within(rentalForm()).queryByRole('radio')).not.toBeInTheDocument();
    expect(within(rentalForm()).getByText('Transferencia')).toBeInTheDocument();
    expect(within(rentalForm()).getByLabelText('Referencia bancaria')).toBeInTheDocument();
    expect(within(rentalForm()).getByLabelText('Fecha de la transferencia')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver alquileres' })).toHaveAttribute('href', '/alquileres');
  });

  it('records the rent as a transfer with its bank reference and date, and shows the receipt', async () => {
    const fetchMock = stubApi({
      ...rentalsApi,
      [`POST ${RENTALS}/charges`]: () => jsonResponse(buildRentalCharge({ id: 'charge-3', receiptNumber: 15, method: 'transfer' }), 201),
    });
    const user = renderRentals();
    await user.click(screen.getByRole('tab', { name: 'Alquileres' }));
    await within(rentalForm()).findByRole('option', { name: 'Café del Club' });

    await user.selectOptions(within(rentalForm()).getByLabelText('Inquilino'), 'tenant-1');
    await user.selectOptions(within(rentalForm()).getByLabelText('Espacio'), 'space-1');
    await user.type(within(rentalForm()).getByLabelText('Referencia bancaria'), 'TR-998');
    await user.type(within(rentalForm()).getByLabelText('Fecha de la transferencia'), '2026-11-10');
    await user.click(within(rentalForm()).getByRole('button', { name: 'Cobrar alquiler' }));
    expect(within(rentalForm()).getByText('Se cobrarán $ 80.000 a Café del Club por el alquiler de Buffet de 11/2026, en Transferencia.')).toBeInTheDocument();
    await user.click(within(rentalForm()).getByRole('button', { name: 'Confirmar cobro' }));

    const status = await within(rentalForm()).findByRole('status');
    expect(status).toHaveTextContent('Alquiler cobrado. Comprobante N.º 15.');
    expect(within(status).getByRole('link', { name: 'Descargar PDF' })).toHaveAttribute('href', `${RENTALS}/charges/charge-3/receipt.pdf`);
    expect(bodyOf(fetchMock, `POST ${RENTALS}/charges`)).toEqual({
      tenantId: 'tenant-1',
      spaceId: 'space-1',
      period: '2026-11',
      amount: 80000,
      method: 'transfer',
      transferReference: 'TR-998',
      transferDate: '2026-11-10',
      requestId: expect.stringMatching(/.{8,}/),
    });
  });

  it('shows the link but no charge form without payments:collect', async () => {
    stubApi(rentalsApi);
    const user = renderRentals({ canCollect: false });
    await user.click(screen.getByRole('tab', { name: 'Alquileres' }));

    expect(await screen.findByText('Su usuario no puede registrar cobros de alquileres.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Cobrar alquiler por transferencia' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver alquileres' })).toBeInTheDocument();
  });

  it('goes back to the member search from the rentals tab', async () => {
    stubApi(rentalsApi);
    const user = renderRentals();
    await user.click(screen.getByRole('tab', { name: 'Alquileres' }));
    await user.click(screen.getByRole('tab', { name: 'Cobros a socios' }));

    expect(screen.getByLabelText('DNI del socio')).toBeInTheDocument();
  });
});

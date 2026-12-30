import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CategoryCatalog } from '../../categories/hooks/useCategoryCatalog';
import { retiredClubCategories } from '../../categories/test/fixtures';
import type { DisciplineCatalog } from '../../disciplines/hooks/useDisciplineCatalog';
import { buildDiscipline } from '../../disciplines/test/fixtures';
import { buildMember, jsonResponse } from '../../members/test/fixtures';
import { buildPayment } from '../../payments/test/fixtures';
import type { Charge } from '../../payments/types/payment';
import { buildScholarshipType } from '../../scholarships/test/fixtures';
import { EnrollmentScreen } from './EnrollmentScreen';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const TODAY = '2026-10-05';
const categoryCatalog: CategoryCatalog = { state: { phase: 'ready', categories: retiredClubCategories }, retry: vi.fn() };

const catalog: DisciplineCatalog = {
  state: { phase: 'ready', disciplines: [buildDiscipline(), buildDiscipline({ id: 'disc-2', name: 'Vóley' })] },
  retry: vi.fn(),
};

const CHARGE: Charge = {
  lines: [
    { kind: 'enrollment', period: '2026-10', amount: 20000 },
    { kind: 'socialFee', period: '2026-10', amount: 20000 },
    { kind: 'activityFee', period: '2026-10', disciplineId: 'disc-1', amount: 20000, prorated: false },
  ],
  total: 60000,
};

type Handler = (init?: RequestInit) => Response | Promise<Response>;

function stubApi(overrides: Record<string, Handler> = {}) {
  const routes: Record<string, Handler> = {
    'GET /api/members?search=30123456': () => jsonResponse([]),
    'GET /api/scholarships/types?status=active': () => jsonResponse([]),
    'POST /api/payments/enrollment-preview': () => jsonResponse(CHARGE),
    'POST /api/enrollment': () =>
      jsonResponse({ member: buildMember({ id: 'member-9', memberNumber: '0009' }), payment: buildPayment({ id: 'pay-9' }) }, 201),
    'GET /api/notices/welcome/pay-9': () =>
      jsonResponse({ memberId: 'member-9', recipient: 'member', recipientName: 'Lucía Ríos', link: 'https://wa.me/5491155551234?text=hola', numberIssue: false }),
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

const keysOf = (fetchMock: ReturnType<typeof stubApi>) =>
  fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`);
const callsTo = (fetchMock: ReturnType<typeof stubApi>, key: string) =>
  fetchMock.mock.calls.filter(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}` === key);

function setup() {
  const props = { today: TODAY, catalog, categoryCatalog, onSaved: vi.fn(), onCancel: vi.fn() };
  const user = userEvent.setup({ delay: null });
  render(<EnrollmentScreen {...props} />);
  return { user, ...props };
}

type User = ReturnType<typeof userEvent.setup>;

async function fillData(user: User) {
  await user.type(screen.getByLabelText('Nombre'), 'Lucía');
  await user.type(screen.getByLabelText('Apellido'), 'Ríos');
  await user.type(screen.getByLabelText('DNI'), '30123456');
  await user.type(screen.getByLabelText('Fecha de nacimiento (opcional)'), '1990-03-15');
  await user.type(screen.getByLabelText('WhatsApp'), '1155551234');
  // The consent is part of the data step: a signed paper, dated today by default.
  await user.click(screen.getByRole('radio', { name: 'Consentimiento en papel' }));
}

const next = (user: User) => user.click(screen.getByRole('button', { name: 'Continuar' }));

async function reachDisciplines(user: User) {
  await fillData(user);
  await next(user);
  await screen.findByRole('checkbox', { name: 'Básquet' });
}

async function reachPayment(user: User) {
  await reachDisciplines(user);
  await user.click(screen.getByRole('checkbox', { name: 'Básquet' }));
  await next(user);
  await screen.findByRole('table', { name: 'Detalle del cobro' });
}

describe('EnrollmentScreen: steps', () => {
  it('starts with the personal data only and always offers Cancelar', async () => {
    const { user, onCancel } = setup();

    expect(screen.getByText('Paso 1 de 3 · Datos')).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Básquet' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Volver' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('validates the data before moving on', async () => {
    const { user } = setup();
    await next(user);

    expect(screen.getByText('Ingresá el nombre.')).toBeInTheDocument();
    expect(screen.getByText('Paso 1 de 3 · Datos')).toBeInTheDocument();
  });

  it('asks for the consent in the data step and does not move on without it', async () => {
    const fetchMock = stubApi();
    const { user } = setup();
    await user.type(screen.getByLabelText('Nombre'), 'Lucía');
    await user.type(screen.getByLabelText('Apellido'), 'Ríos');
    await user.type(screen.getByLabelText('DNI'), '30123456');
    await user.type(screen.getByLabelText('Fecha de nacimiento (opcional)'), '1990-03-15');
    await user.type(screen.getByLabelText('WhatsApp'), '1155551234');
    await next(user);

    expect(screen.getByText('Elegí cómo se dio el consentimiento.')).toBeInTheDocument();
    expect(screen.getByText('Paso 1 de 3 · Datos')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Consentimiento virtual' })).toBeInTheDocument();
    expect(keysOf(fetchMock)).toEqual([]);
  });

  it('keeps Cancelar on every step', async () => {
    stubApi();
    const { user } = setup();

    await reachDisciplines(user);
    expect(screen.getByText('Paso 2 de 3 · Disciplinas')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeEnabled();

    await user.click(screen.getByRole('checkbox', { name: 'Básquet' }));
    await next(user);
    await screen.findByRole('table', { name: 'Detalle del cobro' });
    expect(screen.getByText('Paso 3 de 3 · Cobro')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeEnabled();
  });

  it('shows the three steps and moves the current marker as the secretary advances', async () => {
    stubApi();
    const { user } = setup();
    const items = () => Array.from(document.querySelectorAll('.stepper__item'));

    expect(items().map((item) => item.textContent)).toEqual(['1Datos', '2Disciplinas', '3Cobro']);
    expect(items()[0]).toHaveAttribute('aria-current', 'step');
    expect(items()[0]).not.toHaveAttribute('data-done');

    await reachDisciplines(user);
    expect(items()[0]).toHaveAttribute('data-done', 'true');
    expect(items()[1]).toHaveAttribute('aria-current', 'step');
    expect(items()[2]).not.toHaveAttribute('aria-current');
  });

  it('asks for at least one discipline before the payment step', async () => {
    stubApi();
    const { user } = setup();
    await reachDisciplines(user);
    await next(user);

    expect(screen.getByText('Elegí al menos una disciplina.')).toBeInTheDocument();
    expect(screen.getByText('Paso 2 de 3 · Disciplinas')).toBeInTheDocument();
  });

  it('shows, once a discipline is chosen, the category that covers the age of the data step, and registers the member with it', async () => {
    const fetchMock = stubApi();
    const { user } = setup();
    await reachDisciplines(user);
    expect(screen.queryByLabelText(/^Categoría/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Básquet' }));
    await user.click(screen.getByRole('checkbox', { name: 'Vóley' }));

    expect(screen.getByLabelText('Categoría en Básquet')).toHaveValue('Mayor');
    expect(screen.getByLabelText('Categoría en Básquet')).toHaveAccessibleDescription('Le corresponde por la edad: 36 años.');
    expect(screen.getByLabelText('Categoría en Vóley')).toHaveAccessibleDescription(/todavía no tiene categorías cargadas/);

    await next(user);
    await user.click(await screen.findByRole('radio', { name: 'Efectivo' }));
    await user.click(screen.getByRole('button', { name: 'Crear socio' }));
    await waitFor(() => expect(callsTo(fetchMock, 'POST /api/enrollment')).toHaveLength(1));
    const body = JSON.parse(String(callsTo(fetchMock, 'POST /api/enrollment')[0]![1]!.body));
    expect(body.member).toMatchObject({ disciplineIds: ['disc-1', 'disc-2'], disciplineCategories: { 'disc-1': 'Mayor' } });
  });

  it('settles the category again when the birth date is corrected on the way back', async () => {
    stubApi();
    const { user } = setup();
    await reachDisciplines(user);
    await user.click(screen.getByRole('checkbox', { name: 'Básquet' }));
    await user.click(screen.getByRole('button', { name: 'Volver' }));

    const birthDate = await screen.findByLabelText('Fecha de nacimiento (opcional)');
    await user.clear(birthDate);
    await user.type(birthDate, '2015-04-01');
    await user.type(screen.getByLabelText('Nombre del tutor'), 'Ana Ríos');
    await user.type(screen.getByLabelText('Contacto del tutor'), '1155552222');
    await next(user);

    expect(await screen.findByLabelText('Categoría en Básquet')).toHaveValue('Infantil');
  });

  it('returns to the disciplines and loads the categories again when the server refuses one', async () => {
    stubApi({
      'POST /api/enrollment': () =>
        jsonResponse({ error: 'validation_error', message: 'Validation failed', fieldErrors: { 'disciplineCategories.disc-1': 'Inactive categories cannot be newly assigned: Mayor' } }, 400),
    });
    const { user, categoryCatalog: shared } = setup();
    await reachPayment(user);
    await user.click(await screen.findByRole('radio', { name: 'Efectivo' }));
    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Las categorías cambiaron mientras cargabas el alta.');
    expect(screen.getByRole('checkbox', { name: 'Básquet' })).toBeChecked();
    expect(shared.retry).toHaveBeenCalledTimes(1);
  });

  it('keeps what was entered when going back and forth', async () => {
    stubApi();
    const { user } = setup();
    await reachPayment(user);

    await user.click(screen.getByRole('button', { name: 'Volver' }));
    expect(await screen.findByRole('checkbox', { name: 'Básquet' })).toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: 'Vóley' }));

    await user.click(screen.getByRole('button', { name: 'Volver' }));
    expect(await screen.findByLabelText('Nombre')).toHaveValue('Lucía');
    expect(screen.getByLabelText('Apellido')).toHaveValue('Ríos');
    expect(screen.getByLabelText('DNI')).toHaveValue('30123456');
    expect(screen.getByLabelText('Fecha de nacimiento (opcional)')).toHaveValue('1990-03-15');
    expect(screen.queryByLabelText(/^Categoría/)).not.toBeInTheDocument();
    expect(screen.getByLabelText('WhatsApp')).toHaveValue('1155551234');

    await next(user);
    // The disciplines changed on the way back, so both are still ticked, including the one added later.
    expect(await screen.findByRole('checkbox', { name: 'Básquet' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Vóley' })).toBeChecked();
  });

  it('refuses a DNI that already belongs to a member before any money is taken', async () => {
    const fetchMock = stubApi({ 'GET /api/members?search=30123456': () => jsonResponse([buildMember()]) });
    const { user } = setup();
    await fillData(user);
    await next(user);

    expect(await screen.findByText('Ya existe un socio con ese DNI.')).toBeInTheDocument();
    expect(screen.getByText('Paso 1 de 3 · Datos')).toBeInTheDocument();
    expect(keysOf(fetchMock)).not.toContain('POST /api/members');
  });
});

describe('EnrollmentScreen: consent', () => {
  it('shows the text of the virtual consent and needs its acceptance to continue', async () => {
    stubApi();
    const { user } = setup();
    await fillData(user);
    await user.click(screen.getByRole('radio', { name: 'Consentimiento virtual' }));

    const text = screen.getByRole('region', { name: 'Consentimiento para el tratamiento de datos personales' });
    expect(within(text).getByText(/Ley 25\.326 de Protección de los Datos Personales/)).toBeInTheDocument();
    expect(within(text).getByText(/Club Atlético Independiente, con domicilio en Av\. Senador Pérez 178, San Salvador de Jujuy/)).toBeInTheDocument();

    await next(user);
    expect(screen.getByText('Marcá que el socio leyó la información y presta su consentimiento.')).toBeInTheDocument();
    expect(screen.getByText('Paso 1 de 3 · Datos')).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'El socio leyó la información y presta su consentimiento' }));
    await next(user);
    expect(await screen.findByText('Paso 2 de 3 · Disciplinas')).toBeInTheDocument();
  });

  it('asks for the signing date of the paper, today by default, and refuses a future one', async () => {
    stubApi();
    const { user } = setup();
    await fillData(user);

    const date = screen.getByLabelText('Fecha de firma');
    expect(date).toHaveValue(TODAY);
    await user.clear(date);
    await user.type(date, '2026-10-06');
    await next(user);
    expect(screen.getByText('La fecha de firma no puede ser futura.')).toBeInTheDocument();
    expect(screen.getByText('Paso 1 de 3 · Datos')).toBeInTheDocument();
  });

  it('sends the virtual consent with the text version and its acceptance when the member is created', async () => {
    const fetchMock = stubApi();
    const { user } = setup();
    await fillData(user);
    await user.click(screen.getByRole('radio', { name: 'Consentimiento virtual' }));
    await user.click(screen.getByRole('checkbox', { name: 'El socio leyó la información y presta su consentimiento' }));
    await next(user);
    await screen.findByRole('checkbox', { name: 'Básquet' });
    await user.click(screen.getByRole('checkbox', { name: 'Básquet' }));
    await next(user);
    await screen.findByRole('table', { name: 'Detalle del cobro' });
    await user.click(screen.getByRole('radio', { name: 'Efectivo' }));
    await user.click(screen.getByRole('button', { name: 'Crear socio' }));
    await screen.findByRole('heading', { name: 'Socio dado de alta' });
    const { member } = JSON.parse(String(callsTo(fetchMock, 'POST /api/enrollment')[0]![1]!.body));
    expect(member.consent).toEqual({ form: 'virtual', textVersion: 'draft-2026-12', accepted: true });
  });

  it('sends the paper consent with its date', async () => {
    const fetchMock = stubApi();
    const { user } = setup();
    await reachPayment(user);
    await user.click(screen.getByRole('radio', { name: 'Efectivo' }));
    await user.click(screen.getByRole('button', { name: 'Crear socio' }));
    await screen.findByRole('heading', { name: 'Socio dado de alta' });

    const { member } = JSON.parse(String(callsTo(fetchMock, 'POST /api/enrollment')[0]![1]!.body));
    expect(member.consent).toEqual({ form: 'paper', givenOn: TODAY });
  });

  it('keeps the consent when going back and forth between the steps', async () => {
    stubApi();
    const { user } = setup();
    await reachDisciplines(user);

    await user.click(screen.getByRole('button', { name: 'Volver' }));
    expect(await screen.findByRole('radio', { name: 'Consentimiento en papel' })).toBeChecked();
    expect(screen.getByLabelText('Fecha de firma')).toHaveValue(TODAY);
  });

  it('goes back to the data step with a Spanish message when the server refuses the consent', async () => {
    const fetchMock = stubApi({
      'POST /api/enrollment': () =>
        jsonResponse({ error: 'validation_error', message: 'Validation failed', fieldErrors: { consent: 'Consent text version is not the current one' } }, 400),
    });
    const { user } = setup();
    await reachPayment(user);
    await user.click(screen.getByRole('radio', { name: 'Efectivo' }));
    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    expect(await screen.findByText('El texto del consentimiento cambió. Recargá la página e intentá de nuevo.')).toBeInTheDocument();
    expect(screen.getByText('Paso 1 de 3 · Datos')).toBeInTheDocument();
    expect(callsTo(fetchMock, 'POST /api/enrollment')).toHaveLength(1);
  });
});

describe('EnrollmentScreen: collecting and creating', () => {
  it('shows what to collect, and saves nothing until Crear socio is pressed', async () => {
    const fetchMock = stubApi();
    const { user } = setup();
    await reachPayment(user);

    const table = screen.getByRole('table', { name: 'Detalle del cobro' });
    expect(within(table).getByRole('row', { name: /Total.*60\.000/ })).toBeInTheDocument();
    expect(callsTo(fetchMock, 'POST /api/payments/enrollment-preview')).toHaveLength(1);
    expect(JSON.parse(String(callsTo(fetchMock, 'POST /api/payments/enrollment-preview')[0]![1]!.body))).toEqual({ disciplineIds: ['disc-1'] });
    expect(keysOf(fetchMock)).not.toContain('POST /api/enrollment');
    expect(screen.getByRole('button', { name: 'Crear socio' })).toBeDisabled();
  });

  it('takes on a scholar with nothing to collect: no method is asked and the scholarship travels with the member', async () => {
    const free: Charge = { lines: CHARGE.lines.map((line) => ({ ...line, amount: 0, covered: line.amount, scholarship: 'Beca total' })), total: 0 };
    let priced = 0;
    const fetchMock = stubApi({
      'GET /api/scholarships/types?status=active': () => jsonResponse([buildScholarshipType()]),
      'POST /api/payments/enrollment-preview': () => jsonResponse(priced++ === 0 ? { ...CHARGE, classPrice: 5000 } : free),
    });
    const { user } = setup();
    await reachPayment(user);
    await user.selectOptions(await screen.findByLabelText('Beca'), 'Beca total');

    expect(await screen.findByText(/no hay nada para cobrar/)).toBeInTheDocument();
    expect(screen.getByText('Cuota social 10/2026 (Beca total)')).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Medio de pago' })).not.toBeInTheDocument();
    expect(screen.queryByText(/por clase/i)).not.toBeInTheDocument();
    expect(JSON.parse(String(callsTo(fetchMock, 'POST /api/payments/enrollment-preview')[1]![1]!.body))).toEqual({ disciplineIds: ['disc-1'], scholarshipTypeId: 'total' });

    await user.click(screen.getByRole('button', { name: 'Crear socio' }));
    await screen.findByRole('heading', { name: 'Socio dado de alta' });
    const { payment, scholarship } = JSON.parse(String(callsTo(fetchMock, 'POST /api/enrollment')[0]![1]!.body));
    expect(scholarship).toEqual({ typeId: 'total' });
    expect(payment).toMatchObject({ method: 'cash', concepts: [{ kind: 'enrollment' }, { kind: 'socialFee' }, { kind: 'activityFee' }] });
  });

  it('still enrolls when the scholarships cannot be read, and says so', async () => {
    stubApi({ 'GET /api/scholarships/types?status=active': () => jsonResponse({ error: 'internal' }, 500) });
    const { user } = setup();
    await reachPayment(user);
    expect(await screen.findByText(/No se pudieron cargar las becas/)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Efectivo' }));
    expect(screen.getByRole('button', { name: 'Crear socio' })).toBeEnabled();
  });

  it('registers the member and collects in one request, with the concepts the server priced', async () => {
    const fetchMock = stubApi();
    const { user, onSaved } = setup();
    await reachPayment(user);

    await user.click(screen.getByRole('radio', { name: 'Efectivo' }));
    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    await screen.findByRole('heading', { name: 'Socio dado de alta' });
    expect(onSaved).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Finalizar' }));
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onSaved.mock.calls[0]![0]).toMatchObject({ id: 'member-9' });

    // One write, not two: the member and the collection cannot be stored apart any more.
    expect(keysOf(fetchMock).filter((key) => key === 'POST /api/enrollment')).toHaveLength(1);

    const { member, payment } = JSON.parse(String(callsTo(fetchMock, 'POST /api/enrollment')[0]![1]!.body));
    expect(member).toMatchObject({ dni: '30123456', disciplineIds: ['disc-1'] });
    expect(payment).toMatchObject({
      method: 'cash',
      concepts: [{ kind: 'enrollment' }, { kind: 'socialFee', period: '2026-10' }, { kind: 'activityFee', period: '2026-10', disciplineId: 'disc-1' }],
    });
    expect(payment.requestId).toEqual(expect.any(String));
  });

  it('offers the welcome with the receipt once the enrollment is collected', async () => {
    const fetchMock = stubApi();
    const { user } = setup();
    await reachPayment(user);
    await user.click(screen.getByRole('radio', { name: 'Efectivo' }));
    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    // The WhatsApp link is locked until the PDF is downloaded (guided flow).
    const locked = await screen.findByRole('link', { name: 'Enviar bienvenida por WhatsApp a Lucía Ríos' });
    expect(locked).toHaveAttribute('aria-disabled', 'true');
    expect(locked).not.toHaveAttribute('href');
    expect(callsTo(fetchMock, 'GET /api/notices/welcome/pay-9')).toHaveLength(1);

    const download = screen.getByRole('link', { name: 'Descargar PDF' });
    expect(download).toHaveAttribute('href', '/api/payments/pay-9/receipt.pdf');
    expect(download).toHaveAttribute('download');
    expect(download).toHaveAccessibleDescription('Descargue el PDF y adjúntelo en WhatsApp junto al mensaje.');
    // jsdom cannot navigate: swallow the default action so the click only unlocks the next step.
    const swallow = (event: Event) => event.preventDefault();
    document.addEventListener('click', swallow);
    await user.click(download);
    document.removeEventListener('click', swallow);

    const send = screen.getByRole('link', { name: 'Enviar bienvenida por WhatsApp a Lucía Ríos' });
    expect(send).not.toHaveAttribute('aria-disabled');
    expect(send).toHaveAttribute('href', 'https://wa.me/5491155551234?text=hola');
    expect(send).toHaveAttribute('target', '_blank');

    await user.click(screen.getByRole('button', { name: 'Ver comprobante' }));
    expect(within(screen.getByRole('dialog', { name: 'Comprobante de pago' })).getByRole('region', { name: 'Comprobante' })).toBeInTheDocument();
  });

  describe('welcome email', () => {
    const welcomeWithEmail = (email: unknown) => () =>
      jsonResponse({ memberId: 'member-9', recipient: 'member', recipientName: 'Lucía Ríos', link: 'https://wa.me/5491155551234?text=hola', numberIssue: false, email });
    const EMAIL_KEY = 'POST /api/notices/welcome/pay-9/email';

    async function enroll(user: User) {
      await reachPayment(user);
      await user.click(screen.getByRole('radio', { name: 'Efectivo' }));
      await user.click(screen.getByRole('button', { name: 'Crear socio' }));
    }

    it('does not offer the email when the mailbox is not configured or the recipient has no address', async () => {
      for (const reason of ['mail_not_configured', 'no_email', 'guardian_without_email'] as const) {
        stubApi({ 'GET /api/notices/welcome/pay-9': welcomeWithEmail({ available: false, reason }) });
        const { user } = setup();
        await enroll(user);
        await screen.findByRole('link', { name: /Enviar bienvenida por WhatsApp/ });
        expect(screen.queryByRole('button', { name: /Enviar por email/ })).not.toBeInTheDocument();
        cleanup();
      }
    });

    it('sends the email to the masked address and confirms it', async () => {
      const fetchMock = stubApi({
        'GET /api/notices/welcome/pay-9': welcomeWithEmail({ available: true, maskedAddress: 'l***@gmail.com' }),
        [EMAIL_KEY]: () => jsonResponse({ sent: true, maskedAddress: 'l***@gmail.com', sentAt: '2026-11-10T14:05:00.000Z' }),
      });
      const { user } = setup();
      await enroll(user);

      expect(callsTo(fetchMock, EMAIL_KEY)).toHaveLength(0);
      await user.click(await screen.findByRole('button', { name: 'Enviar por email a l***@gmail.com' }));
      expect(await screen.findByText(/^Enviado el \d{2}\/\d{2}\/\d{4} \d{2}:\d{2} a l\*\*\*@gmail\.com\.$/)).toBeInTheDocument();
      expect(callsTo(fetchMock, EMAIL_KEY)).toHaveLength(1);
      expect(screen.getByRole('button', { name: 'Finalizar' })).toBeEnabled();
    });

    it('shows a failure, lets the secretary retry, and never blocks finishing', async () => {
      let attempts = 0;
      stubApi({
        'GET /api/notices/welcome/pay-9': welcomeWithEmail({ available: true, maskedAddress: 'l***@gmail.com' }),
        [EMAIL_KEY]: () => {
          attempts += 1;
          return attempts === 1 ? jsonResponse({ error: 'mail_send_failed', message: 'The email could not be sent' }, 502) : jsonResponse({ sent: true, maskedAddress: 'l***@gmail.com', sentAt: '2026-11-10T14:05:00.000Z' });
        },
      });
      const { user } = setup();
      await enroll(user);

      await user.click(await screen.findByRole('button', { name: 'Enviar por email a l***@gmail.com' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo enviar el email.');
      expect(screen.getByRole('button', { name: 'Finalizar' })).toBeEnabled();

      await user.click(screen.getByRole('button', { name: 'Reintentar envío por email' }));
      expect(await screen.findByText(/^Enviado el \d{2}\/\d{2}\/\d{4} \d{2}:\d{2} a l\*\*\*@gmail\.com\.$/)).toBeInTheDocument();
      expect(attempts).toBe(2);
    });
  });

  it('tells the secretary to fix the number when the welcome cannot be sent', async () => {
    stubApi({
      'GET /api/notices/welcome/pay-9': () =>
        jsonResponse({ memberId: 'member-9', recipient: 'guardian', recipientName: 'Ana Ríos', link: null, numberIssue: true }),
    });
    const { user } = setup();
    await reachPayment(user);
    await user.click(screen.getByRole('radio', { name: 'Efectivo' }));
    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    expect(await screen.findByText(/Corrija el contacto del responsable/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Enviar bienvenida/ })).not.toBeInTheDocument();
  });

  it('does not collect anything when the member cannot be created, and goes back to the DNI', async () => {
    const fetchMock = stubApi({ 'POST /api/enrollment': () => jsonResponse({ error: 'conflict', message: 'A member with this DNI already exists' }, 409) });
    const { user, onSaved } = setup();
    await reachPayment(user);

    await user.click(screen.getByRole('radio', { name: 'Efectivo' }));
    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    expect(await screen.findByText('Ya existe un socio con ese DNI.')).toBeInTheDocument();
    expect(screen.getByText('Paso 1 de 3 · Datos')).toBeInTheDocument();
    expect(callsTo(fetchMock, 'POST /api/enrollment')).toHaveLength(1);
    expect(onSaved).not.toHaveBeenCalled();
  });

  // Nothing is stored when the collection fails, member included, so there is no half-saved alta to recover: the
  // secretary presses again and the same idempotency key keeps a retry from ever charging twice.
  it('leaves no member behind when the collection fails, and retries the whole act with the same key', async () => {
    let attempts = 0;
    const fetchMock = stubApi({
      'POST /api/enrollment': () =>
        ++attempts === 1
          ? jsonResponse({ error: 'conflict', message: 'Already paid: enrollment', stage: 'collection' }, 409)
          : jsonResponse({ member: buildMember({ id: 'member-9', memberNumber: '0009' }), payment: buildPayment({ id: 'pay-9' }) }, 201),
    });
    const { user, onSaved } = setup();
    await reachPayment(user);

    await user.click(screen.getByRole('radio', { name: 'Efectivo' }));
    await user.click(screen.getByRole('button', { name: 'Crear socio' }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText(/El socio se guardó/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reintentar cobro' })).not.toBeInTheDocument();
    // Still on the collection step, and free to go back: no member exists to be stuck with.
    expect(screen.getByRole('button', { name: 'Volver' })).toBeEnabled();
    expect(onSaved).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Crear socio' }));
    await user.click(await screen.findByRole('button', { name: 'Finalizar' }));
    expect(onSaved).toHaveBeenCalledTimes(1);

    const [first, second] = callsTo(fetchMock, 'POST /api/enrollment').map(([, init]) => JSON.parse(String(init!.body)));
    expect(second.payment.requestId).toBe(first.payment.requestId);
  });
});

describe('EnrollmentScreen: enrolling by class', () => {
  const PREVIEW = 'POST /api/payments/enrollment-preview';
  type Classes = Array<{ disciplineId: string; quantity: number }>;

  /** Prices like the server on a day the option is offered: the month, or the classes when the body names them. */
  const offered: Handler = (init) => {
    const { classes } = JSON.parse(String(init?.body)) as { classes?: Classes };
    if (!classes) return jsonResponse({ ...CHARGE, classPrice: 10000 });
    const lines = classes.map(({ disciplineId, quantity }) => ({ kind: 'classPass', period: '2026-10', disciplineId, quantity, amount: quantity * 10000 }));
    return jsonResponse({
      lines: [{ kind: 'enrollment', period: '2026-10', amount: 20000 }, ...lines],
      total: 20000 + lines.reduce((sum, line) => sum + line.amount, 0),
      classPrice: 10000,
    });
  };
  const option = () => screen.getByRole('checkbox', { name: 'Cobrar por clase' });
  const total = (amount: RegExp) => screen.findByRole('row', { name: amount });

  it('is not shown on the days the club does not offer it', async () => {
    stubApi();
    const { user } = setup();
    await reachPayment(user);
    expect(screen.queryByRole('checkbox', { name: 'Cobrar por clase' })).not.toBeInTheDocument();
  });

  it('starts every discipline at one class, never goes below, and charges only the enrollment and the classes', async () => {
    const fetchMock = stubApi({ [PREVIEW]: offered });
    const { user } = setup();
    await reachDisciplines(user);
    await user.click(screen.getByRole('checkbox', { name: 'Básquet' }));
    await user.click(screen.getByRole('checkbox', { name: 'Vóley' }));
    await next(user);
    await screen.findByRole('table', { name: 'Detalle del cobro' });

    expect(option()).not.toBeChecked();
    await user.click(option());
    await total(/Total.*40\.000/);
    const basket = within(screen.getByRole('group', { name: 'Clases de Básquet' }));
    const volley = within(screen.getByRole('group', { name: 'Clases de Vóley' }));
    expect(basket.getByRole('status')).toHaveTextContent('1');
    expect(volley.getByRole('status')).toHaveTextContent('1');
    expect(basket.getByRole('button', { name: 'Quitar una clase de Básquet' })).toBeDisabled();

    await user.click(basket.getByRole('button', { name: 'Agregar una clase de Básquet' }));
    await total(/Total.*50\.000/);
    expect(screen.getByRole('row', { name: /2 clases de Básquet 10\/2026/ })).toBeInTheDocument();
    expect(screen.queryByRole('row', { name: /Cuota/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Efectivo' }));
    await user.click(screen.getByRole('button', { name: 'Crear socio' }));
    await screen.findByRole('heading', { name: 'Socio dado de alta' });
    const { payment } = JSON.parse(String(callsTo(fetchMock, 'POST /api/enrollment')[0]![1]!.body));
    expect(payment.concepts).toEqual([
      { kind: 'enrollment' },
      { kind: 'classPass', period: '2026-10', disciplineId: 'disc-1', quantity: 2 },
      { kind: 'classPass', period: '2026-10', disciplineId: 'disc-2', quantity: 1 },
    ]);
  });

  it('goes back to the month when unticked, and to one class when ticked again', async () => {
    stubApi({ [PREVIEW]: offered });
    const { user } = setup();
    await reachPayment(user);
    await user.click(option());
    await user.click(await screen.findByRole('button', { name: 'Agregar una clase de Básquet' }));
    await total(/Total.*40\.000/);
    await user.click(option());
    await total(/Total.*60\.000/);
    await user.click(option());
    await total(/Total.*30\.000/);
  });

  it('does not let the member be created until the total on screen is the one of the current choice', async () => {
    let release: (() => void) | undefined;
    stubApi({
      [PREVIEW]: async (init) => {
        if (String(init?.body).includes('classes')) await new Promise<void>((resolve) => { release = resolve; });
        return offered(init);
      },
    });
    const { user } = setup();
    await reachPayment(user);
    await user.click(screen.getByRole('radio', { name: 'Efectivo' }));
    expect(screen.getByRole('button', { name: 'Crear socio' })).toBeEnabled();
    await user.click(option());
    expect(screen.getByRole('button', { name: 'Crear socio' })).toBeDisabled();
    release!();
    await total(/Total.*30\.000/);
    expect(screen.getByRole('button', { name: 'Crear socio' })).toBeEnabled();
  });

  it('explains it when the offer ended meanwhile, and lets the secretary go back to the month', async () => {
    stubApi({
      [PREVIEW]: (init) =>
        String(init?.body).includes('classes') ? jsonResponse({ error: 'conflict', message: 'Enrolling by class is not offered today' }, 409) : offered(init),
    });
    const { user } = setup();
    await reachPayment(user);
    await user.click(option());
    expect(await screen.findByRole('alert')).toHaveTextContent('Hoy ya no se puede inscribir por clase. Desmarcá la opción para cobrar el mes.');
    expect(screen.getByRole('button', { name: 'Crear socio' })).toBeDisabled();
    await user.click(option());
    await total(/Total.*60\.000/);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

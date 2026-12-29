import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../members/test/fixtures';
import { todayInClub } from '../../members/utils/member-format';
import { buildCampSeason, buildCharge, buildEnrollment, buildMedicalRecord, DAILY_RATE } from '../test/fixtures';
import { bodyOf, callsTo, stubCampApi, type Handler } from '../test/stub-api';
import { EnrollmentsPanel } from './EnrollmentsPanel';

afterEach(() => vi.unstubAllGlobals());

const LIST = 'GET /api/camp/enrollments';
/** With the medical record as the next step; without `camp:medical` the button says "Guardar inscripción". */
const SAVE = 'Guardar y continuar';
const CREATE = 'POST /api/camp/enrollments';

const mora = buildEnrollment();
const teo = buildEnrollment({ id: 'enr-2', firstName: 'Teo', lastName: 'Sosa', dni: '51222333', turno: 'afternoon', modality: 'month', modalityName: 'Mes completo', endsOn: '2027-01-12', memberId: 'm-1' });
const annulment = { reason: 'x', by: 'u', at: '2026-12-11T00:00:00.000Z' };

function stubApi(overrides: Record<string, Handler> = {}) {
  return stubCampApi({
    'GET /api/camp/season': () => jsonResponse(buildCampSeason()),
    [LIST]: () => jsonResponse([mora, teo]),
    'GET /api/camp/charges': () => jsonResponse([buildCharge(), buildCharge({ id: 'charge-2', enrollmentId: 'enr-2', annulment })]),
    ...overrides,
  });
}

const all = { canManage: true, canReadMedical: true, canCollect: true, canAnnul: true };
const rowOf = async (name: string) => (await screen.findByRole('button', { name })).closest('tr')!;

async function fillForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Nombre'), 'Lia');
  await user.type(screen.getByLabelText('Apellido'), 'Ruiz');
  await user.type(screen.getByLabelText('DNI'), '52.333.444');
  await user.type(screen.getByLabelText('Fecha de nacimiento'), '2017-05-06');
  await user.type(screen.getByLabelText('Domicilio'), 'Laprida 20');
  await user.type(screen.getByLabelText('Teléfono de la mamá'), '3815551111');
  await user.click(screen.getByRole('radio', { name: 'Tarde' }));
  await user.click(await screen.findByRole('radio', { name: 'Mes completo' }));
  await user.type(screen.getByLabelText('Fecha de inicio'), '2027-01-04');
  await user.type(screen.getByLabelText('Nombre del padre, madre o tutor que firmó'), 'Ana Ruiz');
}

describe('EnrollmentsPanel list', () => {
  it('lists each child with the stay, the membership and whether it has a live charge', async () => {
    const fetchMock = stubApi();
    render(<EnrollmentsPanel {...all} />);

    const first = within(await rowOf('Mora Paz'));
    ['50111222', 'Mañana', 'Quincena', '14/12/2026 al 28/12/2026'].forEach((text) => expect(first.getByText(text)).toBeInTheDocument());
    expect(first.getByTestId('member')).toHaveTextContent('No');
    expect(first.getByTestId('charged')).toHaveTextContent('Cobrado');
    const second = within(await rowOf('Teo Sosa'));
    expect(second.getByTestId('member')).toHaveTextContent('Sí');
    expect(second.getByTestId('charged')).toHaveTextContent('Sin cobrar');
    expect(callsTo(fetchMock, 'GET /api/camp/charges')).toHaveLength(1);
  });

  it('filters with the counters without asking the server again, and pressing one again clears it', async () => {
    const fetchMock = stubApi();
    const user = userEvent.setup();
    render(<EnrollmentsPanel {...all} />);
    await rowOf('Mora Paz');

    const unpaid = screen.getByRole('button', { name: '1 Sin cobrar' });
    await user.click(unpaid);
    expect(unpaid).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'Mora Paz' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Teo Sosa' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('1 de 2 chicos');

    await user.click(unpaid);
    await user.click(screen.getByRole('button', { name: '1 Turno mañana' }));
    expect(screen.getByRole('button', { name: 'Mora Paz' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Teo Sosa' })).not.toBeInTheDocument();
    expect(callsTo(fetchMock, LIST)).toHaveLength(1);
  });

  it('searches as it is typed, and offers to clear the filters when nobody matches', async () => {
    stubApi();
    const user = userEvent.setup();
    render(<EnrollmentsPanel {...all} />);
    await rowOf('Mora Paz');

    await user.type(screen.getByRole('searchbox', { name: 'Buscar por nombre o DNI' }), '512');
    expect(screen.queryByRole('button', { name: 'Mora Paz' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Quincena' }));
    expect(screen.getByText('Ningún chico coincide con la búsqueda o los filtros.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Quitar filtros' }));
    expect(screen.getByRole('button', { name: 'Mora Paz' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toHaveValue('');
  });

  it('offers to retry when the list cannot be loaded', async () => {
    let failed = false;
    stubApi({ [LIST]: () => (failed ? jsonResponse([mora]) : ((failed = true), new Response('', { status: 500 }))) });
    render(<EnrollmentsPanel {...all} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('button', { name: 'Mora Paz' })).toBeInTheDocument();
  });

  it('hides the new enrollment button without camp:manage', async () => {
    stubApi();
    render(<EnrollmentsPanel {...all} canManage={false} />);
    await rowOf('Mora Paz');
    expect(screen.queryByRole('button', { name: 'Nueva inscripción' })).not.toBeInTheDocument();
  });
});

describe('EnrollmentsPanel new enrollment', () => {
  it('shows when the period ends and warns that it has fewer days at the full price', async () => {
    stubApi();
    const user = userEvent.setup();
    render(<EnrollmentsPanel {...all} />);
    await user.click(await screen.findByRole('button', { name: 'Nueva inscripción' }));

    await user.click(await screen.findByRole('radio', { name: 'Mes completo' }));
    await user.type(screen.getByLabelText('Fecha de inicio'), '2027-01-20');
    expect(screen.getByLabelText('Fecha de fin')).toHaveTextContent('31/01/2027');
    expect(screen.getByText('El mes completo termina el 31/01/2027: son 12 días, al precio completo de la modalidad.')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Quincena' }));
    expect(screen.getByLabelText('Fecha de fin')).toHaveTextContent('03/02/2027');
    expect(screen.queryByText(/completo termina el/)).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText('Fecha de inicio'));
    await user.type(screen.getByLabelText('Fecha de inicio'), '2027-02-15');
    expect(screen.getByLabelText('Fecha de fin')).toHaveTextContent('28/02/2027');
    expect(screen.getByText('La colonia termina el 28/02/2027: son 14 días en lugar de 15, al precio completo de la modalidad.')).toBeInTheDocument();

    // A Saturday is refused at once: the next control is a button, so leaving the field would not show it.
    const weekend = 'La colonia es de lunes a viernes: elija un día de semana.';
    await user.clear(screen.getByLabelText('Fecha de inicio'));
    await user.type(screen.getByLabelText('Fecha de inicio'), '2027-02-27');
    expect(screen.getByText(weekend)).toBeInTheDocument();
    expect(screen.queryByText(/La colonia termina/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Semana' }));
    await user.clear(screen.getByLabelText('Fecha de inicio'));
    await user.type(screen.getByLabelText('Fecha de inicio'), '2027-02-24');
    expect(screen.getByText('La colonia termina el 28/02/2027: son 5 días en lugar de 7, al precio completo de la modalidad.')).toBeInTheDocument();
    expect(screen.queryByText(weekend)).not.toBeInTheDocument();
  });

  it('sums up the stay and its price as the form is filled', async () => {
    stubApi();
    const user = userEvent.setup();
    render(<EnrollmentsPanel {...all} />);
    await user.click(await screen.findByRole('button', { name: 'Nueva inscripción' }));
    const summary = within(screen.getByRole('complementary', { name: 'Resumen' }));
    expect(summary.getByText('Complete el formulario para ver la estadía y el precio.')).toBeInTheDocument();

    await fillForm(user);
    ['Lia Ruiz', 'Tarde, 14:00 a 18:00', 'Mes completo', '04/01/2027 al 31/01/2027', '$ 220.000'].forEach((text) => expect(summary.getByText(text)).toBeInTheDocument());
  });

  it('asks for the last day of a price per day and multiplies it by the weekdays', async () => {
    const created = buildEnrollment({ id: 'enr-3', firstName: 'Lia', lastName: 'Ruiz' });
    const fetchMock = stubApi({
      'GET /api/camp/season': () => jsonResponse(buildCampSeason({ rates: [...buildCampSeason().rates, DAILY_RATE] })),
      [CREATE]: () => jsonResponse(created, 201),
      'GET /api/camp/enrollments/enr-3': () => jsonResponse(created),
      'GET /api/camp/charges?enrollmentId=enr-3': () => jsonResponse([]),
    });
    const user = userEvent.setup();
    render(<EnrollmentsPanel {...all} canReadMedical={false} />);
    await user.click(await screen.findByRole('button', { name: 'Nueva inscripción' }));
    await fillForm(user);
    await user.click(screen.getByRole('radio', { name: 'Por día' }));
    await user.type(screen.getByLabelText('Fecha de fin'), '2027-01-09');
    expect(screen.getByText('La colonia es de lunes a viernes: elija un día de semana.')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Fecha de fin'));
    await user.type(screen.getByLabelText('Fecha de fin'), '2027-01-12');

    const summary = within(screen.getByRole('complementary', { name: 'Resumen' }));
    expect(summary.getByText('7 días de lunes a viernes')).toBeInTheDocument();
    expect(summary.getByText('$ 84.000')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guardar inscripción' }));
    await screen.findByRole('heading', { name: 'Lia Ruiz' });
    expect(bodyOf(fetchMock, CREATE)).toMatchObject({ modality: 'daily', startsOn: '2027-01-04', endsOn: '2027-01-12' });
  });

  it('offers to retry when the prices cannot be loaded', async () => {
    let failed = false;
    stubApi({ 'GET /api/camp/season': () => (failed ? jsonResponse(buildCampSeason()) : ((failed = true), new Response('', { status: 500 }))) });
    const user = userEvent.setup();
    render(<EnrollmentsPanel {...all} />);
    await user.click(await screen.findByRole('button', { name: 'Nueva inscripción' }));
    await user.click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('radio', { name: 'Quincena' })).toBeInTheDocument();
  });

  it('sends the paper form and opens the new detail', async () => {
    const created = buildEnrollment({ id: 'enr-3', firstName: 'Lia', lastName: 'Ruiz' });
    const fetchMock = stubApi({
      [CREATE]: () => jsonResponse(created, 201),
      'GET /api/camp/enrollments/enr-3': () => jsonResponse(created),
      'GET /api/camp/charges?enrollmentId=enr-3': () => jsonResponse([]),
    });
    const user = userEvent.setup();
    render(<EnrollmentsPanel {...all} canReadMedical={false} />);
    await user.click(await screen.findByRole('button', { name: 'Nueva inscripción' }));

    await fillForm(user);
    expect(screen.getByLabelText('Fecha de fin')).toHaveTextContent('31/01/2027');
    expect(screen.getByText('Los padres no necesitan figurar.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Agregar persona' }));
    await user.click(screen.getByRole('button', { name: 'Agregar persona' }));
    await user.click(screen.getByRole('button', { name: 'Quitar persona 2' }));
    await user.type(screen.getByLabelText('Nombre y apellido (persona 1)'), 'Rosa Gil');
    await user.type(screen.getByLabelText('DNI (persona 1)'), '20111222');
    await user.type(screen.getByLabelText('Parentesco (persona 1)'), 'Tía');
    await user.click(screen.getByRole('button', { name: 'Guardar inscripción' }));

    expect(await screen.findByRole('heading', { name: 'Lia Ruiz' })).toBeInTheDocument();
    expect(bodyOf(fetchMock, CREATE)).toEqual({
      firstName: 'Lia', lastName: 'Ruiz', dni: '52333444', birthDate: '2017-05-06', address: 'Laprida 20', motherPhone: '3815551111',
      turno: 'afternoon', modality: 'month', startsOn: '2027-01-04',
      pickupPersons: [{ fullName: 'Rosa Gil', dni: '20111222', relationship: 'Tía' }],
      consent: { guardianName: 'Ana Ruiz', givenOn: todayInClub() },
    });
  });

  describe('medical record step', () => {
    const created = buildEnrollment({ id: 'enr-3', firstName: 'Lia', lastName: 'Ruiz', consent: { ...mora.consent, guardianName: 'Ana Ruiz' } });
    const MEDICAL = '/api/camp/enrollments/enr-3/medical';

    async function reachMedicalStep(saveMedical: Handler) {
      const fetchMock = stubApi({
        [CREATE]: () => jsonResponse(created, 201),
        'GET /api/camp/enrollments/enr-3': () => jsonResponse(created),
        'GET /api/camp/charges?enrollmentId=enr-3': () => jsonResponse([]),
        [`GET ${MEDICAL}`]: () => jsonResponse(buildMedicalRecord({ enrollmentId: 'enr-3' })),
        [`PUT ${MEDICAL}`]: saveMedical,
      });
      const user = userEvent.setup();
      render(<EnrollmentsPanel {...all} />);
      await user.click(await screen.findByRole('button', { name: 'Nueva inscripción' }));
      expect(screen.getByText('Paso 1 de 2 · Datos')).toBeInTheDocument();
      await fillForm(user);
      await user.click(screen.getByRole('button', { name: SAVE }));
      expect(await screen.findByText('Paso 2 de 2 · Ficha médica')).toBeInTheDocument();
      return { fetchMock, user };
    }

    async function answerAllNo(user: ReturnType<typeof userEvent.setup>) {
      for (const no of screen.getAllByRole('radio', { name: 'No' })) await user.click(no);
    }

    it('follows the enrollment, signed by the guardian, and ends in the detail', async () => {
      const { fetchMock, user } = await reachMedicalStep(() => jsonResponse(buildMedicalRecord({ enrollmentId: 'enr-3' })));
      expect(screen.getByLabelText('Firmado por')).toHaveValue('Ana Ruiz');

      // Health data is never assumed: every question must be answered.
      await user.click(screen.getByRole('button', { name: 'Guardar ficha médica' }));
      expect(screen.getAllByRole('radio', { name: 'Sí' })[0]).toHaveFocus();
      expect(callsTo(fetchMock, `PUT ${MEDICAL}`)).toHaveLength(0);

      await answerAllNo(user);
      await user.click(screen.getByRole('button', { name: 'Guardar ficha médica' }));
      expect(await screen.findByRole('heading', { name: 'Lia Ruiz' })).toBeInTheDocument();
      expect(bodyOf(fetchMock, `PUT ${MEDICAL}`)).toMatchObject({ allergic: false, takesMedication: false, signedBy: 'Ana Ruiz' });
      expect(callsTo(fetchMock, CREATE)).toHaveLength(1);
    });

    it('keeps the answers when the save fails and never enrolls twice', async () => {
      let failed = false;
      const { fetchMock, user } = await reachMedicalStep(() => (failed ? jsonResponse(buildMedicalRecord({ enrollmentId: 'enr-3' })) : ((failed = true), new Response('', { status: 500 }))));
      await answerAllNo(user);
      await user.click(screen.getByRole('button', { name: 'Guardar ficha médica' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo completar la operación. Intente de nuevo.');

      await user.click(screen.getByRole('button', { name: 'Guardar ficha médica' }));
      expect(await screen.findByRole('heading', { name: 'Lia Ruiz' })).toBeInTheDocument();
      expect(callsTo(fetchMock, CREATE)).toHaveLength(1);
    });

    it('can be left for later', async () => {
      const { fetchMock, user } = await reachMedicalStep(() => new Response('', { status: 500 }));
      await user.click(screen.getByRole('button', { name: 'Cargar después' }));
      expect(await screen.findByRole('heading', { name: 'Lia Ruiz' })).toBeInTheDocument();
      expect(callsTo(fetchMock, `PUT ${MEDICAL}`)).toHaveLength(0);
    });
  });

  it('does not send an incomplete form', async () => {
    const fetchMock = stubApi();
    render(<EnrollmentsPanel {...all} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Nueva inscripción' }));
    await userEvent.click(screen.getByRole('button', { name: SAVE }));

    expect(screen.getByLabelText('Nombre')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Ingrese el teléfono del papá o de la mamá.')).toBeInTheDocument();
    expect(callsTo(fetchMock, CREATE)).toHaveLength(0);
  });

  it('checks each field when the user leaves it, and clears the error as it is corrected', async () => {
    stubApi();
    const user = userEvent.setup();
    render(<EnrollmentsPanel {...all} />);
    await user.click(await screen.findByRole('button', { name: 'Nueva inscripción' }));
    const dni = screen.getByLabelText('DNI');

    await user.type(dni, '123');
    expect(dni).not.toHaveAttribute('aria-invalid');
    await user.tab();
    expect(dni).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Ingrese un DNI de 7 u 8 dígitos.')).toBeInTheDocument();
    // Fields not visited yet stay quiet.
    expect(screen.getByLabelText('Domicilio')).not.toHaveAttribute('aria-invalid');

    await user.type(dni, '45678');
    expect(dni).not.toHaveAttribute('aria-invalid');
  });

  it('says which fields are optional', async () => {
    stubApi();
    render(<EnrollmentsPanel {...all} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Nueva inscripción' }));
    ['Nombre', 'Apellido', 'DNI', 'Fecha de nacimiento', 'Domicilio', 'Fecha de inicio'].forEach((label) => expect(screen.getByLabelText(label)).toBeRequired());
    ['Teléfono propio (opcional)', 'Mail (opcional)'].forEach((label) => expect(screen.getByLabelText(label)).not.toBeRequired());
    ['Mañana', 'Tarde', 'Quincena'].forEach((name) => expect(screen.getByRole('radio', { name })).toBeRequired());
    expect(screen.getByText(/Complete el teléfono del papá o el de la mamá/)).toBeInTheDocument();
  });

  // The form is longer than the screen: without the focus, saving with a wrong field above looks like nothing happened.
  it.each([
    ['DNI', 'DNI'],
    ['Teléfono de la mamá', 'Teléfono del papá'],
  ])('takes the user to the field to correct when "%s" is missing', async (missing, focused) => {
    const fetchMock = stubApi();
    const user = userEvent.setup();
    render(<EnrollmentsPanel {...all} />);
    await user.click(await screen.findByRole('button', { name: 'Nueva inscripción' }));
    await fillForm(user);
    await user.clear(screen.getByLabelText(missing));
    await user.click(screen.getByRole('button', { name: SAVE }));

    expect(screen.getByLabelText(focused)).toHaveFocus();
    expect(callsTo(fetchMock, CREATE)).toHaveLength(0);
  });

  it.each([
    [{ error: 'conflict', message: 'This DNI is already enrolled in an overlapping period' }, 409, 'Este DNI ya está inscripto en un período que se superpone.'],
    [{ error: 'validation_error', message: 'Validation failed', fieldErrors: { dni: 'DNI must have 7 or 8 digits' } }, 400, 'Revise los datos ingresados.'],
  ])('explains a refusal in Spanish (%#)', async (body, status, message) => {
    stubApi({ [CREATE]: () => jsonResponse(body, status) });
    const user = userEvent.setup();
    render(<EnrollmentsPanel {...all} />);
    await user.click(await screen.findByRole('button', { name: 'Nueva inscripción' }));
    await fillForm(user);
    await user.click(screen.getByRole('button', { name: SAVE }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    if (status === 400) {
      expect(screen.getByLabelText('DNI')).toHaveAttribute('aria-invalid', 'true');
      await waitFor(() => expect(screen.getByLabelText('DNI')).toHaveFocus());
    }
  });
});

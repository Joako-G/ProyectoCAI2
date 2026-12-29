import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../members/test/fixtures';
import { buildCampSeason, buildCharge, buildEnrollment, buildMedicalRecord } from '../test/fixtures';
import { bodyOf, callsTo, stubCampApi, type Handler } from '../test/stub-api';
import type { CampCharge } from '../types/charge';
import { EnrollmentsPanel } from './EnrollmentsPanel';

afterEach(() => vi.unstubAllGlobals());

const MEDICAL = '/api/camp/enrollments/enr-1/medical';
const CHARGES = 'GET /api/camp/charges?enrollmentId=enr-1';
const CHARGE = 'POST /api/camp/charges';
const enrollment = buildEnrollment();
const notFound = () => jsonResponse({ error: 'not_found', message: 'Medical record not found' }, 404);

function stubApi(overrides: Record<string, Handler> = {}, stored = enrollment, charges: CampCharge[] = []) {
  return stubCampApi({
    'GET /api/camp/season': () => jsonResponse(buildCampSeason()),
    'GET /api/camp/enrollments': () => jsonResponse([stored]),
    'GET /api/camp/charges': () => jsonResponse(charges),
    'GET /api/camp/enrollments/enr-1': () => jsonResponse(stored),
    [CHARGES]: () => jsonResponse(charges),
    [`GET ${MEDICAL}`]: () => jsonResponse(buildMedicalRecord()),
    ...overrides,
  });
}

const all = { canManage: true, canReadMedical: true, canCollect: true, canAnnul: true };

async function openDetail(capabilities: Partial<typeof all> = {}) {
  const user = userEvent.setup();
  render(<EnrollmentsPanel {...all} {...capabilities} />);
  await user.click(await screen.findByRole('button', { name: 'Mora Paz' }));
  await screen.findByRole('heading', { name: 'Mora Paz' });
  return user;
}

const region = (name: string) => within(screen.getByRole('region', { name }));

describe('enrollment detail', () => {
  it('shows the enrollment data, the authorized persons and the consent', async () => {
    stubApi();
    await openDetail();

    ['50111222', '04/03/2018', 'San Martín 100', '3815550000', 'Mañana', '14/12/2026 al 28/12/2026'].forEach((text) =>
      expect(screen.getByText(text)).toBeInTheDocument());
    expect(screen.getByText('Rosa Gil · DNI 20111222 · Abuela')).toBeInTheDocument();
    expect(screen.getByText('Laura Gil, 01/12/2026')).toBeInTheDocument();
  });

  it('hides every action and never fetches the medical record without the capabilities', async () => {
    const fetchMock = stubApi();
    await openDetail({ canManage: false, canReadMedical: false, canCollect: false, canAnnul: false });

    expect(screen.queryByRole('region', { name: 'Ficha médica' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar' })).not.toBeInTheDocument();
    expect(await region('Cobro').findByText('Sin cobro registrado.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cobrar' })).not.toBeInTheDocument();
    expect(callsTo(fetchMock, `GET ${MEDICAL}`)).toHaveLength(0);
  });
});

describe('medical record', () => {
  it('says the record was deleted when the season ended, without fetching it or offering to load one', async () => {
    const fetchMock = stubApi({}, buildEnrollment({ medicalPurgedAt: '2027-03-01T02:00:00.000Z' }));
    await openDetail();

    // 23:00 of 28 February in the club.
    expect(region('Ficha médica').getByText('La ficha médica se borró al terminar la temporada (28/02/2027).')).toBeInTheDocument();
    expect(region('Ficha médica').queryByRole('button')).not.toBeInTheDocument();
    expect(callsTo(fetchMock, `GET ${MEDICAL}`)).toHaveLength(0);
  });

  it('shows the stored answers', async () => {
    stubApi();
    await openDetail();

    expect(await region('Ficha médica').findByText('Sí: Penicilina')).toBeInTheDocument();
    expect(region('Ficha médica').getByText('A+')).toBeInTheDocument();
  });

  it('records the first answers of a child without a medical record', async () => {
    const fetchMock = stubApi({
      [`GET ${MEDICAL}`]: notFound,
      [`PUT ${MEDICAL}`]: (init) => jsonResponse(buildMedicalRecord(JSON.parse(String(init?.body)))),
    });
    const user = await openDetail();
    await user.click(await screen.findByRole('button', { name: 'Cargar ficha médica' }));

    const form = region('Ficha médica');
    const answer = (question: string, option: 'Sí' | 'No') => user.click(within(form.getByRole('group', { name: question })).getByRole('radio', { name: option }));
    await answer('¿Es alérgico?', 'No');
    await answer('¿Asmático?', 'Sí');
    await answer('¿Epiléptico?', 'No');
    await answer('¿Problema cardíaco?', 'Sí');
    await answer('¿Problema articular o de los huesos?', 'No');
    await answer('¿Trastorno en la alimentación?', 'No');
    await answer('¿Toma medicación?', 'No');
    await user.type(form.getByLabelText('Firmado por'), 'Laura Gil');
    await user.click(form.getByRole('button', { name: 'Guardar ficha médica' }));
    expect(form.getByLabelText('¿Cuál problema cardíaco?')).toHaveAttribute('aria-invalid', 'true');
    expect(callsTo(fetchMock, `PUT ${MEDICAL}`)).toHaveLength(0);

    await user.type(form.getByLabelText('¿Cuál problema cardíaco?'), 'Soplo');
    await user.click(form.getByRole('button', { name: 'Guardar ficha médica' }));

    expect(await form.findByText('Sí: Soplo')).toBeInTheDocument();
    expect(bodyOf(fetchMock, `PUT ${MEDICAL}`)).toMatchObject({ asthmatic: true, heartCondition: true, heartConditionDetail: 'Soplo', signedBy: 'Laura Gil' });
  });
});

describe('charge', () => {
  const stored = buildCharge({ method: 'cash', discount: 'cash', discountName: 'Pago en efectivo', discountAmount: 5000, amount: 115000 });

  it('offers the member discount only to a linked member', async () => {
    stubApi();
    await openDetail();
    const discount = within(await screen.findByRole('radiogroup', { name: 'Descuento' }));
    expect(discount.queryByRole('radio', { name: 'Socio' })).not.toBeInTheDocument();
    expect(discount.getByRole('radio', { name: 'Convenio Colegio de Arquitectos' })).toHaveAccessibleDescription('− $ 24.000');
  });

  it('cannot take a discount that leaves nothing to charge, nor charge a price the season no longer has', async () => {
    const discounts = [{ id: 'big', name: 'Beca', kind: 'amount' as const, value: 120000, condition: 'none' as const }];
    stubApi({ 'GET /api/camp/season': () => jsonResponse(buildCampSeason({ discounts })) });
    await openDetail();
    expect(await screen.findByRole('radio', { name: 'Beca' })).toBeDisabled();
  });

  it('explains that a removed price cannot be charged', async () => {
    stubApi({}, buildEnrollment({ modality: 'old', modalityName: 'Vieja' }));
    await openDetail();
    expect(await region('Cobro').findByText(/«Vieja» ya no tiene precio en la temporada/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cobrar' })).not.toBeInTheDocument();
  });

  it('shows the breakdown, forces cash for the cash discount, confirms and shows the receipt', async () => {
    let charged = false;
    const fetchMock = stubApi({
      [CHARGES]: () => jsonResponse(charged ? [stored] : []),
      [CHARGE]: () => ((charged = true), jsonResponse(stored, 201)),
    });
    const user = await openDetail();
    const form = region('Cobro');

    await user.click(await form.findByRole('radio', { name: 'QR' }));
    await user.click(form.getByRole('radio', { name: 'Pago en efectivo' }));
    expect(form.getByRole('radio', { name: 'Efectivo' })).toBeChecked();
    expect(form.getByRole('radio', { name: 'QR' })).toBeDisabled();
    expect(form.getByTestId('list-price')).toHaveTextContent('$ 120.000');
    expect(form.getByTestId('discount-amount')).toHaveTextContent('$ 5.000');
    expect(form.getByTestId('total')).toHaveTextContent('$ 115.000');

    await user.click(form.getByRole('button', { name: 'Cobrar' }));
    expect(form.getByText(/Se cobrarán \$ 115\.000/)).toBeInTheDocument();
    expect(callsTo(fetchMock, CHARGE)).toHaveLength(0);
    await user.click(form.getByRole('button', { name: 'Confirmar cobro' }));

    expect(await form.findByRole('status')).toHaveTextContent('Cobro registrado. Comprobante N.º 41.');
    expect(form.getByRole('link', { name: 'Ver comprobante' })).toHaveAttribute('href', '/api/camp/charges/charge-1/receipt.pdf');
    expect(bodyOf(fetchMock, CHARGE)).toMatchObject({ enrollmentId: 'enr-1', discount: 'cash', method: 'cash', requestId: expect.any(String) });
  });

  it('keeps the request id when retrying after a network error', async () => {
    let attempts = 0;
    const fetchMock = stubApi({
      [CHARGES]: () => jsonResponse(attempts > 1 ? [stored] : []),
      [CHARGE]: () => (++attempts === 1 ? Promise.reject(new TypeError('offline')) : jsonResponse(stored, 201)),
    });
    const user = await openDetail();
    const form = region('Cobro');

    await user.click(await form.findByRole('radio', { name: 'Efectivo' }));
    await user.click(form.getByRole('button', { name: 'Cobrar' }));
    await user.click(form.getByRole('button', { name: 'Confirmar cobro' }));
    expect(await form.findByRole('alert')).toHaveTextContent('No se pudo conectar con el servidor.');
    await user.click(form.getByRole('button', { name: 'Confirmar cobro' }));
    await screen.findByText(/Cobro registrado/);

    expect(bodyOf(fetchMock, CHARGE, 1).requestId).toBe(bodyOf(fetchMock, CHARGE, 0).requestId);
  });

  it('explains in Spanish why the server refused the member discount', async () => {
    stubApi(
      { [CHARGE]: () => jsonResponse({ error: 'conflict', message: 'The member discount needs an enrollment linked to an active member' }, 409) },
      buildEnrollment({ memberId: 'm-1' }),
    );
    const user = await openDetail();
    const form = region('Cobro');

    await user.click(await form.findByRole('radio', { name: 'Socio' }));
    await user.click(form.getByRole('radio', { name: 'Débito' }));
    await user.click(form.getByRole('button', { name: 'Cobrar' }));
    await user.click(form.getByRole('button', { name: 'Confirmar cobro' }));

    expect(await form.findByRole('alert')).toHaveTextContent('El descuento para socios requiere que la inscripción corresponda a un socio activo.');
  });

  it('annuls the live charge with a reason and keeps it as history', async () => {
    const annulled = { ...stored, annulment: { reason: 'Error de modalidad', by: 'u', at: '2026-12-11T00:00:00.000Z' } };
    let done = false;
    const fetchMock = stubApi({
      [CHARGES]: () => jsonResponse([done ? annulled : stored]),
      'POST /api/camp/charges/charge-1/annul': () => ((done = true), jsonResponse(annulled)),
    });
    const user = await openDetail();
    const form = region('Cobro');

    expect(await form.findByText(/Comprobante N\.º 41/)).toBeInTheDocument();
    expect(form.getByText('$ 115.000')).toBeInTheDocument();
    await user.click(form.getByRole('button', { name: 'Anular' }));
    await user.click(form.getByRole('button', { name: 'Confirmar anulación' }));
    expect(form.getByRole('alert')).toHaveTextContent('Indique el motivo de la anulación.');
    await user.type(form.getByLabelText('Motivo de la anulación'), 'Error de modalidad');
    await user.click(form.getByRole('button', { name: 'Confirmar anulación' }));

    expect(await form.findByText(/Anulado: Error de modalidad/)).toBeInTheDocument();
    expect(form.getByRole('button', { name: 'Cobrar' })).toBeInTheDocument();
    expect(bodyOf(fetchMock, 'POST /api/camp/charges/charge-1/annul')).toEqual({ reason: 'Error de modalidad' });
  });

  describe('receipt by WhatsApp', () => {
    const WHATSAPP = 'GET /api/camp/charges/charge-1/whatsapp';
    const mother = { relation: 'mother', phone: '3815550000', link: 'https://wa.me/5493815550000?text=mama' };
    const father = { relation: 'father', phone: '3815551111', link: 'https://wa.me/5493815551111?text=papa' };

    async function openSend(contacts: unknown[]) {
      const fetchMock = stubApi({ [WHATSAPP]: () => jsonResponse({ contacts }) }, enrollment, [stored]);
      const user = await openDetail();
      expect(callsTo(fetchMock, WHATSAPP)).toHaveLength(0);
      await user.click(await region('Cobro').findByRole('button', { name: 'Enviar por WhatsApp' }));
      return { user, form: region('Cobro') };
    }

    it('downloads the PDF first and then opens the chat of the only parent with a phone', async () => {
      const { user, form } = await openSend([mother]);
      const pdf = await form.findByRole('link', { name: 'Descargar PDF' });
      expect(pdf).toHaveAttribute('href', '/api/camp/charges/charge-1/receipt.pdf');
      expect(form.getByRole('link', { name: 'Abrir WhatsApp a la mamá de Mora' })).not.toHaveAttribute('href');
      expect(form.queryByRole('radiogroup')).not.toBeInTheDocument();

      await user.click(pdf);
      expect(form.getByRole('link', { name: 'Abrir WhatsApp a la mamá de Mora' })).toHaveAttribute('href', mother.link);
    });

    it('lets the secretary choose between the parents', async () => {
      const { user, form } = await openSend([mother, father]);
      await user.click(await form.findByRole('radio', { name: 'Papá' }));
      await user.click(form.getByRole('link', { name: 'Descargar PDF' }));
      expect(form.getByRole('link', { name: 'Abrir WhatsApp al papá de Mora' })).toHaveAttribute('href', father.link);
    });

    it('leaves with the charge when it is annulled', async () => {
      let done = false;
      stubApi({
        [WHATSAPP]: () => jsonResponse({ contacts: [mother] }),
        [CHARGES]: () => jsonResponse([done ? { ...stored, annulment: { reason: 'Error', by: 'u', at: '2026-12-11T00:00:00.000Z' } } : stored]),
        'POST /api/camp/charges/charge-1/annul': () => ((done = true), jsonResponse(stored)),
      });
      const user = await openDetail();
      const form = region('Cobro');
      await user.click(await form.findByRole('button', { name: 'Enviar por WhatsApp' }));
      await form.findByRole('link', { name: 'Descargar PDF' });
      await user.click(form.getByRole('button', { name: 'Anular' }));
      await user.type(form.getByLabelText('Motivo de la anulación'), 'Error');
      await user.click(form.getByRole('button', { name: 'Confirmar anulación' }));

      expect(await form.findByRole('button', { name: 'Cobrar' })).toBeInTheDocument();
      expect(form.queryByRole('link', { name: 'Descargar PDF' })).not.toBeInTheDocument();
    });

    it('says when no phone can be used', async () => {
      const { form } = await openSend([{ ...mother, link: null }]);
      expect(await form.findByRole('alert')).toHaveTextContent('Ningún teléfono de los padres sirve para WhatsApp. Corríjalo desde Editar.');
    });

    it('offers to retry a failed request', async () => {
      stubApi({ [WHATSAPP]: () => new Response('', { status: 500 }) }, enrollment, [stored]);
      const user = await openDetail();
      await user.click(await region('Cobro').findByRole('button', { name: 'Enviar por WhatsApp' }));
      expect(await region('Cobro').findByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
    });
  });

  it('does not offer to annul without payments:annul', async () => {
    stubApi({}, enrollment, [stored]);
    await openDetail({ canAnnul: false });
    expect(await region('Cobro').findByRole('link', { name: 'Ver comprobante' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Anular' })).not.toBeInTheDocument();
  });
});

describe('editing an enrollment', () => {
  it('locks modality and start date while there is a live charge', async () => {
    const fetchMock = stubApi({ 'PUT /api/camp/enrollments/enr-1': () => jsonResponse(enrollment) }, enrollment, [buildCharge()]);
    const user = await openDetail();
    await region('Cobro').findByText(/Comprobante N\.º 41/);
    await user.click(screen.getByRole('button', { name: 'Editar' }));

    expect(await screen.findByRole('radio', { name: 'Quincena' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Quincena' })).toBeChecked();
    expect(screen.getByLabelText('Fecha de inicio')).toBeDisabled();
    expect(screen.getByText('Ya está cobrada: para cambiar modalidad o fechas, anule el cobro.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Nombre del padre, madre o tutor que firmó')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guardar inscripción' }));

    await screen.findByRole('heading', { name: 'Mora Paz' });
    const body = bodyOf(fetchMock, 'PUT /api/camp/enrollments/enr-1');
    expect(body).toMatchObject({ modality: 'fortnight', startsOn: '2026-12-14' });
    expect(body).not.toHaveProperty('consent');
  });
});

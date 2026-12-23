import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../members/test/fixtures';
import { formatIsoDate, todayInClub } from '../../members/utils/member-format';
import { buildCampSeason, buildEnrollment } from '../test/fixtures';
import { callsTo, stubCampApi, type Handler } from '../test/stub-api';
import { EnrollmentsPanel } from './EnrollmentsPanel';

afterEach(() => vi.unstubAllGlobals());

const today = todayInClub();
const listOf = (turno: string, date: string) => `GET /api/camp/enrollments?turno=${turno}&date=${date}`;

// In the order the server answers: by last and first name.
const gil = buildEnrollment({
  id: 'enr-2', firstName: 'Teo', lastName: 'Gil', dni: '51222333', ownPhone: '3815552222', fatherPhone: '3815553333', motherPhone: undefined,
  pickupPersons: [],
});
const paz = buildEnrollment({
  pickupPersons: [
    { fullName: 'Rosa Gil', dni: '20111222', relationship: 'Abuela' },
    { fullName: 'Juan Paz', dni: '30111222', relationship: 'Tío' },
  ],
});

function stubApi(overrides: Record<string, Handler> = {}) {
  return stubCampApi({
    'GET /api/camp/season': () => jsonResponse(buildCampSeason()),
    'GET /api/camp/enrollments': () => jsonResponse([]),
    'GET /api/camp/charges': () => jsonResponse([]),
    [listOf('morning', today)]: () => jsonResponse([gil, paz]),
    ...overrides,
  });
}

async function openList(canManage = true) {
  const user = userEvent.setup();
  render(<EnrollmentsPanel canManage={canManage} canReadMedical canCollect canAnnul issuedBy="Ana" />);
  await user.click(await screen.findByRole('button', { name: 'Imprimir listado' }));
  return user;
}

const findSheet = () => screen.findByRole('region', { name: 'Hoja del listado' });

describe('Printable list of a turno', () => {
  it('starts with the morning of today, titled with its hours, date and count', async () => {
    const fetchMock = stubApi();
    await openList(false);

    const sheet = within(await findSheet());
    expect(screen.getByLabelText('Turno')).toHaveValue('morning');
    expect(screen.getByLabelText('Fecha')).toHaveValue(today);
    expect(sheet.getByRole('heading', { name: 'Colonia de vacaciones — Turno mañana (8:30 a 12:30)' })).toBeInTheDocument();
    expect(sheet.getByRole('status')).toHaveTextContent(`${formatIsoDate(today)} · 2 inscriptos`);
    expect(sheet.getByText('Retiran los padres o las personas autorizadas de esta lista.')).toBeInTheDocument();
    // The letterhead is hidden on screen (report-print.css), so it is out of reach of the role queries.
    expect(sheet.getByText('Club CAI')).toBeInTheDocument();
    expect(sheet.getByText('Ana')).toBeInTheDocument();
    expect(callsTo(fetchMock, listOf('morning', today))).toHaveLength(1);
  });

  it('shows per child the name, DNI, phones, authorized persons and a signature column', async () => {
    stubApi();
    await openList();

    const table = within(await findSheet()).getByRole('table', { name: 'Listado del turno' });
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent))
      .toEqual(['Apellido y nombre', 'DNI', 'Teléfonos', 'Personas autorizadas a retirar', 'Firma']);
    const [first, second] = within(table).getAllByRole('row').slice(1);
    const cells = (row: HTMLElement) => within(row).getAllByRole('cell');
    const lines = (cell: HTMLElement) => within(cell).queryAllByRole('listitem').map((item) => item.textContent);
    expect(cells(first!)[0]).toHaveTextContent('Gil, Teo');
    expect(cells(first!)[1]).toHaveTextContent('51222333');
    expect(lines(cells(first!)[2]!)).toEqual(['Papá: 3815553333', 'Propio: 3815552222']);
    expect(cells(first!)[3]).toHaveTextContent('Solo los padres');
    expect(cells(first!)[4]).toBeEmptyDOMElement();
    expect(cells(second!)[0]).toHaveTextContent('Paz, Mora');
    expect(lines(cells(second!)[2]!)).toEqual(['Mamá: 3815550000']);
    expect(lines(cells(second!)[3]!)).toEqual(['Rosa Gil · DNI 20111222 · Abuela', 'Juan Paz · DNI 30111222 · Tío']);
  });

  it('carries no medical data and does not ask for it', async () => {
    const fetchMock = stubApi();
    await openList();

    const sheet = await findSheet();
    expect(sheet.textContent).not.toMatch(/sangu|alerg|asm[aá]|epil|card[ií]|medica|médic|salud|alimentari/i);
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/medical'))).toHaveLength(0);
  });

  it('asks again for the chosen turno and date', async () => {
    const fetchMock = stubApi({
      [listOf('afternoon', today)]: () => jsonResponse([paz]),
      [listOf('afternoon', '2027-01-04')]: () => jsonResponse([]),
    });
    const user = await openList();
    await findSheet();

    await user.selectOptions(screen.getByLabelText('Turno'), 'Tarde');
    expect(await screen.findByRole('heading', { name: 'Colonia de vacaciones — Turno tarde (14:00 a 18:00)' })).toBeInTheDocument();
    expect(within(await findSheet()).getByRole('status')).toHaveTextContent('1 inscripto');

    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2027-01-04' } });
    expect(await screen.findByText('No hay inscriptos en ese turno para esa fecha.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Imprimir o guardar como PDF' })).not.toBeInTheDocument();
    expect(callsTo(fetchMock, listOf('afternoon', '2027-01-04'))).toHaveLength(1);
  });

  it('asks for a date instead of listing everyone when it is cleared', async () => {
    const fetchMock = stubApi();
    await openList();
    await findSheet();
    const requests = fetchMock.mock.calls.length;

    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '' } });
    expect(screen.getByText('Elija una fecha para armar el listado.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Hoja del listado' })).not.toBeInTheDocument();
    expect(fetchMock.mock.calls).toHaveLength(requests);
  });

  it('prints through the browser and goes back to the list', async () => {
    stubApi();
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const user = await openList();

    await user.click(await screen.findByRole('button', { name: 'Imprimir o guardar como PDF' }));
    expect(print).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Volver a inscriptos' }));
    expect(screen.getByRole('heading', { name: 'Inscriptos' })).toBeInTheDocument();
    print.mockRestore();
  });
});

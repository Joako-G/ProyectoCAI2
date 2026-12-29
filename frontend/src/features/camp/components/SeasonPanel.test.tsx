import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../members/test/fixtures';
import { buildCampSeason } from '../test/fixtures';
import { SeasonPanel } from './SeasonPanel';

afterEach(() => vi.unstubAllGlobals());

/** Serves the stored season to GETs and answers each PUT with `write`, or echoes its body. */
function stubApi(write?: () => Response) {
  const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method !== 'PUT') return jsonResponse(buildCampSeason());
    return write ? write() : jsonResponse(JSON.parse(String(init.body)));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const writesMade = (fetchMock: ReturnType<typeof stubApi>) => fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT');
const bodySent = (fetchMock: ReturnType<typeof stubApi>) => JSON.parse(String(writesMade(fetchMock)[0]![1]?.body));
const save = () => screen.getByRole('button', { name: 'Guardar cambios' });

async function typeInto(label: string, value: string) {
  const input = screen.getByLabelText(label);
  await userEvent.clear(input);
  await userEvent.type(input, value);
}

async function openPanel() {
  render(<SeasonPanel canManage />);
  await screen.findByLabelText('Precio (precio 1)');
}

describe('SeasonPanel', () => {
  it('shows the stored dates, prices and discounts', async () => {
    stubApi();
    await openPanel();

    expect(screen.getByLabelText('Inicio')).toHaveValue('2026-12-14');
    expect(screen.getByLabelText('Fin')).toHaveValue('2027-02-28');
    expect(screen.getByLabelText('Nombre (precio 2)')).toHaveValue('Quincena');
    expect(screen.getByLabelText('Precio (precio 2)')).toHaveValue('120.000');
    expect(screen.getByLabelText('Cantidad de días (precio 2)')).toHaveValue('15');
    expect(screen.getByLabelText('Se cobra (precio 3)')).toHaveDisplayValue('Mes calendario');
    expect(screen.queryByLabelText('Cantidad de días (precio 3)')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Valor (descuento 2)')).toHaveValue('20');
    expect(screen.getByLabelText('Para quién (descuento 1)')).toHaveDisplayValue('Solo socios');
  });

  it('offers to save only while there are changes, and discards them', async () => {
    stubApi();
    await openPanel();
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument();

    await typeInto('Precio (precio 1)', '80000');
    expect(screen.getByText('Cambios sin guardar')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(screen.getByLabelText('Precio (precio 1)')).toHaveValue('70.000');
    expect(screen.queryByText('Cambios sin guardar')).not.toBeInTheDocument();
  });

  it('saves the changed price and confirms it', async () => {
    const fetchMock = stubApi();
    await openPanel();
    await typeInto('Precio (precio 2)', '130000');
    await userEvent.click(save());

    expect(await screen.findByText('Cambios guardados.')).toBeInTheDocument();
    expect(writesMade(fetchMock)[0]![0]).toBe('/api/camp/season');
    const expected = buildCampSeason();
    expected.rates[1]!.price = 130000;
    expect(bodySent(fetchMock)).toEqual(expected);
  });

  it('adds a price per day and removes another one', async () => {
    const fetchMock = stubApi();
    await openPanel();
    await userEvent.click(screen.getByRole('button', { name: 'Agregar precio' }));
    expect(screen.getByLabelText('Nombre (precio 4)')).toHaveFocus();
    expect(screen.getByLabelText('Se cobra (precio 4)')).toHaveDisplayValue('Por día');
    await userEvent.type(screen.getByLabelText('Nombre (precio 4)'), 'Día suelto');
    await userEvent.type(screen.getByLabelText('Precio (precio 4)'), '12000');
    await userEvent.click(screen.getByRole('button', { name: 'Quitar Semana' }));
    await userEvent.click(save());

    await waitFor(() => expect(writesMade(fetchMock)).toHaveLength(1));
    const { rates } = bodySent(fetchMock);
    expect(rates.map(({ name }: { name: string }) => name)).toEqual(['Quincena', 'Mes completo', 'Día suelto']);
    expect(rates[2]).toEqual({ id: expect.any(String), name: 'Día suelto', price: 12000, unit: 'daily' });
  });

  it('adds and removes discounts', async () => {
    const fetchMock = stubApi();
    await openPanel();
    for (const name of ['Socio', 'Convenio Colegio de Arquitectos', 'Pago en efectivo']) await userEvent.click(screen.getByRole('button', { name: `Quitar ${name}` }));
    expect(screen.getByText('No hay descuentos: se cobra siempre el precio completo.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Agregar descuento' }));
    await userEvent.type(screen.getByLabelText('Nombre (descuento 1)'), 'Hermanos');
    await userEvent.selectOptions(screen.getByLabelText('Tipo (descuento 1)'), 'Porcentaje');
    await userEvent.type(screen.getByLabelText('Valor (descuento 1)'), '10');
    await userEvent.click(save());

    await waitFor(() => expect(writesMade(fetchMock)).toHaveLength(1));
    expect(bodySent(fetchMock).discounts).toEqual([{ id: expect.any(String), name: 'Hermanos', kind: 'percent', value: 10, condition: 'none' }]);
  });

  it('never lets the last price be removed', async () => {
    stubApi();
    await openPanel();
    await userEvent.click(screen.getByRole('button', { name: 'Quitar Semana' }));
    await userEvent.click(screen.getByRole('button', { name: 'Quitar Quincena' }));
    expect(screen.getByRole('button', { name: 'Quitar Mes completo' })).toBeDisabled();
  });

  it('checks a field when it is left, and never sends an invalid form', async () => {
    const fetchMock = stubApi();
    await openPanel();
    await typeInto('Precio (precio 2)', '0');
    expect(screen.getByLabelText('Precio (precio 2)')).not.toHaveAttribute('aria-invalid');
    await userEvent.tab({ shift: true });
    expect(screen.getByLabelText('Precio (precio 2)')).toHaveAttribute('aria-invalid', 'true');

    await userEvent.click(save());
    expect(screen.getByLabelText('Precio (precio 2)')).toHaveFocus();
    expect(writesMade(fetchMock)).toHaveLength(0);
  });

  it('says which prices a discount cannot be used with', async () => {
    stubApi();
    await openPanel();
    await typeInto('Valor (descuento 1)', '70000');
    expect(within(screen.getByRole('group', { name: 'Descuentos' })).getByText('No se puede usar en: Semana.')).toBeInTheDocument();
  });

  it('explains in Spanish why the server refused the change', async () => {
    stubApi(() => jsonResponse({ error: 'validation_error', message: 'Validation failed', fieldErrors: {} }, 400));
    await openPanel();
    await typeInto('Precio (precio 1)', '80000');
    await userEvent.click(save());

    expect(await screen.findByRole('alert')).toHaveTextContent('El servidor rechazó los valores ingresados.');
  });

  it('offers to retry when the season cannot be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('', { status: 500 })).mockImplementation(async () => jsonResponse(buildCampSeason())));
    render(<SeasonPanel canManage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar la temporada.');
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByLabelText('Precio (precio 2)')).toHaveValue('120.000');
  });

  it('is read-only without the capability to manage the camp', async () => {
    stubApi();
    render(<SeasonPanel canManage={false} />);

    expect(await screen.findByLabelText('Precio (precio 1)')).toBeDisabled();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

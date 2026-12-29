import { render, screen } from '@testing-library/react';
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
const save = () => screen.getByRole('button', { name: 'Guardar temporada' });

async function typeInto(label: string, value: string) {
  const input = screen.getByLabelText(label);
  await userEvent.clear(input);
  await userEvent.type(input, value);
}

describe('SeasonPanel', () => {
  it('shows the stored season and tariffs', async () => {
    stubApi();
    render(<SeasonPanel canManage />);

    expect(await screen.findByLabelText('Inicio de la temporada')).toHaveValue('2026-12-14');
    expect(screen.getByLabelText('Fin de la temporada')).toHaveValue('2027-02-28');
    expect(screen.getByLabelText('Quincena')).toHaveValue('120000');
    expect(screen.getByLabelText('Mes completo')).toHaveValue('220000');
    expect(screen.getByLabelText('Descuento para socios')).toHaveValue('20000');
    expect(screen.getByLabelText('Descuento del Colegio de Arquitectos (%)')).toHaveValue('20');
    expect(screen.getByLabelText('Descuento por pago en efectivo')).toHaveValue('5000');
  });

  it('saves the typed season and confirms it', async () => {
    const fetchMock = stubApi();
    render(<SeasonPanel canManage />);
    await screen.findByLabelText('Quincena');

    await typeInto('Quincena', '130000');
    await userEvent.click(save());

    expect(await screen.findByRole('status')).toHaveTextContent('Temporada guardada.');
    const [url, init] = writesMade(fetchMock)[0]!;
    expect(url).toBe('/api/camp/season');
    expect(JSON.parse(String(init?.body))).toEqual(buildCampSeason({ fortnightPrice: 130000 }));
  });

  it('does not send an invalid form', async () => {
    const fetchMock = stubApi();
    render(<SeasonPanel canManage />);
    await screen.findByLabelText('Quincena');

    await typeInto('Quincena', '0');
    await userEvent.click(save());

    expect(screen.getByLabelText('Quincena')).toHaveAttribute('aria-invalid', 'true');
    expect(writesMade(fetchMock)).toHaveLength(0);
  });

  it('explains in Spanish why the server refused the change', async () => {
    stubApi(() => jsonResponse({ error: 'validation_error', message: 'Validation failed', fieldErrors: {} }, 400));
    render(<SeasonPanel canManage />);
    await screen.findByLabelText('Quincena');

    await userEvent.click(save());

    expect(await screen.findByRole('alert')).toHaveTextContent('El servidor rechazó los valores ingresados.');
  });

  it('offers to retry when the season cannot be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('', { status: 500 })).mockImplementation(async () => jsonResponse(buildCampSeason())));
    render(<SeasonPanel canManage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar la temporada.');
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByLabelText('Quincena')).toHaveValue('120000');
  });

  it('is read-only without the capability to manage the camp', async () => {
    stubApi();
    render(<SeasonPanel canManage={false} />);

    expect(await screen.findByLabelText('Quincena')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Guardar temporada' })).not.toBeInTheDocument();
  });
});

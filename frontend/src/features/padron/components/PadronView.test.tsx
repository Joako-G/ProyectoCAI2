import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../members/test/fixtures';
import { buildPadronRow } from '../test/fixtures';
import { PadronView } from './PadronView';

afterEach(() => vi.unstubAllGlobals());

const former = buildPadronRow({ memberId: 'member-2', memberNumber: '0002', firstName: 'Abel', lastName: 'Paz', dni: '28111222', disciplines: ['Básquet'], memberSince: '2024-02-01', tenureMonths: 1, status: 'inactive', endDate: '2025-12-15' });

describe('PadronView', () => {
  it('lists the register columns, with an empty Firma column to sign on paper', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse([buildPadronRow(), former])));
    render(<PadronView issuedBy="Ana" />);

    const table = await screen.findByRole('table', { name: 'Padrón de socios' });
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent))
      .toEqual(['N.º de socio', 'Apellido y nombre', 'DNI', 'Disciplinas', 'Socio desde', 'Antigüedad', 'Estado', 'Firma']);
    const [active, left] = within(table).getAllByRole('row').slice(1);
    expect(within(active!).getAllByRole('cell').map((cell) => cell.textContent))
      .toEqual(['0001', 'Ríos, Lucía', '30111222', 'Básquet, Vóley', '10/03/2025', '20 meses', 'Activo', '']);
    expect(within(left!).getAllByRole('cell').map((cell) => cell.textContent))
      .toEqual(['0002', 'Paz, Abel', '28111222', 'Básquet', '01/02/2024', '1 mes', 'Baja el 15/12/2025', '']);
    expect(screen.getByText('2 socios en el padrón')).toBeInTheDocument();
    expect(screen.queryByText(/teléfono/i)).not.toBeInTheDocument();
  });

  it('starts with the active members of 6 months or more and refetches when a filter changes', async () => {
    const fetchMock = vi.fn(async () => jsonResponse([buildPadronRow()]));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(<PadronView />);
    await screen.findByRole('table', { name: 'Padrón de socios' });
    expect(fetchMock).toHaveBeenLastCalledWith('/api/padron?status=active&minMonths=6', expect.anything());

    await user.selectOptions(screen.getByLabelText('Mostrar'), 'inactive');
    await vi.waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith('/api/padron?status=inactive&minMonths=6', expect.anything()));

    await user.selectOptions(screen.getByLabelText('Mostrar'), 'all');
    await user.clear(screen.getByLabelText('Antigüedad mínima (meses)'));
    await user.type(screen.getByLabelText('Antigüedad mínima (meses)'), '12');
    await vi.waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith('/api/padron?status=all&minMonths=12', expect.anything()));
  });

  it('searches by what the secretary types', async () => {
    const fetchMock = vi.fn(async () => jsonResponse([buildPadronRow()]));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(<PadronView />);
    await screen.findByRole('table', { name: 'Padrón de socios' });
    await user.type(screen.getByRole('searchbox', { name: 'Buscar' }), 'Ríos');
    await vi.waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith('/api/padron?status=active&minMonths=6&search=R%C3%ADos', expect.anything()));
  });

  it('says so when nobody meets the conditions', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse([])));
    render(<PadronView />);
    expect(await screen.findByText('Ningún socio cumple las condiciones elegidas.')).toBeInTheDocument();
  });

  it('shows a loading state and then an error with a retry that reloads', async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(jsonResponse([buildPadronRow()]));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(<PadronView />);
    expect(screen.getByRole('status')).toHaveTextContent('Cargando');
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar el padrón');
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('table', { name: 'Padrón de socios' })).toBeInTheDocument();
  });

  it('prints through the browser so it can be saved as PDF', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse([buildPadronRow()])));
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const user = userEvent.setup();
    render(<PadronView />);
    await screen.findByRole('table', { name: 'Padrón de socios' });
    await user.click(screen.getByRole('button', { name: 'Imprimir o guardar como PDF' }));
    expect(print).toHaveBeenCalledTimes(1);
    print.mockRestore();
  });
});

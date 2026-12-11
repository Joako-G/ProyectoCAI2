import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../members/test/fixtures';
import { buildMonth, dicMonth, septMonth } from '../test/fixtures';
import type { HistorySearchResult } from '../types/history';
import { HistoryView } from './HistoryView';

afterEach(() => vi.unstubAllGlobals());

const MONTHS = [septMonth().month, buildMonth({ period: '2025-10', sheetName: 'OCTUBRE', receiptCount: 0, columnTotals: [0, 0, 0, 0, 0, 0] }), dicMonth().month];
const NO_RESULTS: HistorySearchResult = { results: [], truncated: false };

/** A server with the given months; `search` answers each query. Unknown requests fail the test. */
function stubServer({ months = MONTHS, search = () => NO_RESULTS, failMonths = 0 }: { months?: typeof MONTHS; search?: (q: string) => HistorySearchResult; failMonths?: number } = {}) {
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url === '/api/history/months') return failMonths ? jsonResponse({ error: 'x', message: 'x' }, failMonths) : jsonResponse(months);
    if (url === '/api/history/months/2025-09') return jsonResponse(septMonth());
    if (url === '/api/history/months/2025-10') return jsonResponse({ month: months[1], rows: [] });
    if (url === '/api/history/months/2025-12') return jsonResponse(dicMonth());
    if (url.startsWith('/api/history/search?q=')) return jsonResponse(search(decodeURIComponent(url.slice('/api/history/search?q='.length))));
    throw new Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const headers = () => within(screen.getByRole('table', { name: /recibos de/i })).getAllByRole('columnheader').map((header) => header.textContent);

describe('HistoryView: months', () => {
  it('shows a tab per month in workbook order and opens the first one', async () => {
    stubServer();
    render(<HistoryView />);
    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['SEPT', 'OCTUBRE', 'DIC']);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('Ana Perez')).toBeInTheDocument();
  });

  it('shows the sheet\'s own labels and column order, then the next sheet\'s own', async () => {
    stubServer();
    render(<HistoryView />);
    await screen.findByText('Ana Perez');
    expect(headers()).toEqual(['RECIBO', 'FECHA', 'APELLIDO Y NOMBRE', 'DNI', 'CONCEPTO', 'RUBRO BALANCE', 'CELULAR', 'MES', 'INSCRIPCION/ PRUEBA', 'C.SOC', 'ACTVIDAD', 'RECARGO/CARNET', 'ALQUILERES', 'TOTAL']);

    await userEvent.click(screen.getByRole('tab', { name: 'DIC' }));
    expect(await screen.findByText('Carla Diaz')).toBeInTheDocument();
    expect(headers()).toContain('COLONIA');
    expect(headers().indexOf('COLONIA')).toBe(9);
    expect(headers().at(-1)).toBe('TOTAL');
  });

  it('shows each receipt as the sheet has it: date, DNI without separators and amounts as pesos', async () => {
    stubServer();
    render(<HistoryView />);
    const row = (await screen.findByText('Beto Gomez')).closest('tr')!;
    const cells = within(row).getAllByRole('cell').map((cell) => cell.textContent);
    expect(cells.slice(0, 5)).toEqual(['2', '01/09/2025', 'Beto Gomez', '22333444', 'CUOTA']);
    expect(cells.slice(8)).toEqual(['', '$ 2.500', '', '', '$ 700', '$ 3.200']);
  });

  it('adds a subtotal row for each date and the total of the month at the end', async () => {
    stubServer();
    render(<HistoryView />);
    await screen.findByText('Ana Perez');
    const table = screen.getByRole('table', { name: /recibos de/i });
    const subtotals = within(table).getAllByRole('row').filter((row) => /^Subtotal/.test(row.textContent ?? ''));
    expect(subtotals.map((row) => row.textContent)).toEqual([
      'Subtotal 01/09/2025 (2 recibos)$ 3.500$ 700$ 4.200',
      'Subtotal 02/09/2025 (1 recibo)$ 500$ 500',
    ]);
    const total = within(table).getAllByRole('row').at(-1)!;
    expect(total.textContent).toBe('Total de SEPT (3 recibos)$ 3.500$ 1.200$ 4.700');
  });

  it('says so when a month has no receipts', async () => {
    stubServer();
    render(<HistoryView />);
    await userEvent.click(await screen.findByRole('tab', { name: 'OCTUBRE' }));
    expect(await screen.findByText('Este mes no tiene recibos importados.')).toBeInTheDocument();
  });

  it('says where the data comes from', async () => {
    stubServer();
    render(<HistoryView />);
    expect(await screen.findByText(/ingresos\.xlsx/)).toBeInTheDocument();
  });

  it('says so when nothing was imported yet', async () => {
    stubServer({ months: [] });
    render(<HistoryView />);
    expect(await screen.findByText('Todavía no hay datos históricos importados.')).toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  it('explains a failed load in Spanish and retries', async () => {
    const fetchMock = stubServer({ failMonths: 500 });
    render(<HistoryView />);
    expect(await screen.findByText('No se pudo cargar el histórico.')).toBeInTheDocument();
    fetchMock.mockImplementation(async (url: string, _init?: RequestInit) => (url === '/api/history/months' ? jsonResponse([septMonth().month]) : jsonResponse(septMonth())));
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Ana Perez')).toBeInTheDocument();
  });

  it('only reads: no request other than GET', async () => {
    const fetchMock = stubServer();
    render(<HistoryView />);
    await screen.findByText('Ana Perez');
    expect(fetchMock.mock.calls.every(([, init]) => init?.method === undefined || init.method === 'GET')).toBe(true);
  });
});

describe('HistoryView: search', () => {
  const hit = { ...septMonth().rows[1]!, period: '2025-09', sheetName: 'SEPT' };
  const december = { ...dicMonth().rows[0]!, period: '2025-12', sheetName: 'DIC' };

  it('keeps the search button off until two characters are typed', async () => {
    stubServer();
    render(<HistoryView />);
    await screen.findByText('Ana Perez');
    const button = screen.getByRole('button', { name: 'Buscar' });
    expect(button).toBeDisabled();
    await userEvent.type(screen.getByRole('searchbox', { name: /nombre, dni o n°/i }), 'a');
    expect(button).toBeDisabled();
    await userEvent.type(screen.getByRole('searchbox', { name: /nombre, dni o n°/i }), 'n');
    expect(button).toBeEnabled();
  });

  it('searches across months and shows which month each result is from', async () => {
    const fetchMock = stubServer({ search: () => ({ results: [hit, december], truncated: false }) });
    render(<HistoryView />);
    await screen.findByText('Ana Perez');
    await userEvent.type(screen.getByRole('searchbox', { name: /nombre, dni o n°/i }), 'Gomez{Enter}');
    const results = await screen.findByRole('table', { name: 'Resultados de la búsqueda' });
    const rows = within(results).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent));
    expect(rows).toEqual([
      ['SEPT', '2', '01/09/2025', 'Beto Gomez', '22333444', '$ 3.200', 'Ver en SEPT'],
      ['DIC', '9', '02/12/2025', 'Carla Diaz', '', '$ 700', 'Ver en DIC'],
    ]);
    expect(fetchMock).toHaveBeenCalledWith('/api/history/search?q=Gomez', expect.anything());
  });

  it('opens the month of a result', async () => {
    stubServer({ search: () => ({ results: [december], truncated: false }) });
    render(<HistoryView />);
    await screen.findByText('Ana Perez');
    await userEvent.type(screen.getByRole('searchbox', { name: /nombre, dni o n°/i }), 'Carla{Enter}');
    await userEvent.click(await screen.findByRole('button', { name: 'Ver en DIC' }));
    expect(await screen.findByRole('tab', { name: 'DIC', selected: true })).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Resultados de la búsqueda' })).not.toBeInTheDocument();
  });

  it('says so when nothing matches and when there are more results than shown', async () => {
    stubServer({ search: (q) => (q === 'zzz' ? NO_RESULTS : { results: [hit], truncated: true }) });
    render(<HistoryView />);
    await screen.findByText('Ana Perez');
    const input = screen.getByRole('searchbox', { name: /nombre, dni o n°/i });
    await userEvent.type(input, 'zzz{Enter}');
    expect(await screen.findByText('No se encontraron recibos para "zzz".')).toBeInTheDocument();
    await userEvent.clear(input);
    await userEvent.type(input, 'Gomez{Enter}');
    expect(await screen.findByText(/Se muestran los primeros resultados/)).toBeInTheDocument();
  });

  it('clears the search and goes back to the month', async () => {
    stubServer({ search: () => ({ results: [hit], truncated: false }) });
    render(<HistoryView />);
    await screen.findByText('Ana Perez');
    await userEvent.type(screen.getByRole('searchbox', { name: /nombre, dni o n°/i }), 'Gomez{Enter}');
    await screen.findByRole('table', { name: 'Resultados de la búsqueda' });
    await userEvent.click(screen.getByRole('button', { name: 'Limpiar búsqueda' }));
    expect(screen.queryByRole('table', { name: 'Resultados de la búsqueda' })).not.toBeInTheDocument();
    expect(await screen.findByText('Ana Perez')).toBeInTheDocument();
  });
});

import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildDiscipline } from '../../disciplines/test/fixtures';
import { jsonResponse } from '../../members/test/fixtures';
import { buildRevenue, buildSettlement } from '../test/fixtures';
import { downloadXlsx } from '../utils/download-xlsx';
import { ReportsView } from './ReportsView';

vi.mock('../utils/download-xlsx', () => ({ downloadXlsx: vi.fn(async () => undefined) }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.mocked(downloadXlsx).mockClear();
});

type Routes = { revenue?: unknown; settlement?: unknown; disciplines?: unknown };

function stubApi({ revenue = buildRevenue(), settlement = buildSettlement(), disciplines = [buildDiscipline()] }: Routes = {}) {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.startsWith('/api/reports/revenue')) return jsonResponse(revenue);
    if (url.startsWith('/api/reports/discipline-settlement')) return jsonResponse(settlement);
    if (url.startsWith('/api/disciplines')) return jsonResponse(disciplines);
    throw new Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const reportCalls = (fetchMock: ReturnType<typeof stubApi>) =>
  fetchMock.mock.calls.map(([url]) => url).filter((url) => url.startsWith('/api/reports'));

describe('ReportsView: revenue', () => {
  it('asks for nothing until the report is generated, then shows the total and its breakdown', async () => {
    const fetchMock = stubApi();
    const user = userEvent.setup();
    render(<ReportsView />);
    expect(reportCalls(fetchMock)).toEqual([]);

    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-10-05' } });
    await user.click(screen.getByRole('button', { name: 'Generar reporte' }));

    expect(await screen.findByText('Fecha: 05/10/2026')).toBeInTheDocument();
    expect(reportCalls(fetchMock)).toEqual(['/api/reports/revenue?granularity=daily&date=2026-10-05']);
    expect(screen.getByText('Total recaudado')).toBeInTheDocument();
    expect(screen.getByTestId('revenue-total')).toHaveTextContent('$ 4.500');

    const concepts = screen.getByRole('table', { name: 'Recaudación por concepto' });
    expect(within(concepts).getAllByRole('row').slice(1).map((row) => row.textContent)).toEqual(['Cuotas sociales133,3 %$ 1.500,00', 'Cuotas de actividades166,7 %$ 3.000,00', 'TOTAL2100,0 %$ 4.500,00']);
    const methods = screen.getByRole('table', { name: 'Recaudación por medio de pago' });
    expect(within(methods).getAllByRole('row').slice(1).map((row) => row.textContent)).toEqual(['Efectivo88,9 %$ 4.000,00', 'QR11,1 %$ 500,00', 'TOTAL100,0 %$ 4.500,00']);
    const receipts = screen.getByRole('table', { name: 'Comprobantes del período' });
    expect(within(receipts).getAllByRole('row').slice(1).map((row) => row.textContent)).toEqual(['105/10/2026Lucía Ríos (N° 0001)Cuotas sociales, Cuotas de actividadesEfectivo$ 4.000,00', '205/10/2026Ana Gómez (N° 0002)Cuotas socialesQR$ 500,00', 'TOTAL$ 4.500,00']);
  });

  it('shows trial classes as their own concept and names the payer of a receipt that has no member', async () => {
    stubApi({
      revenue: buildRevenue({
        total: 7500,
        byConcept: [{ concept: 'socialFee', total: 1500 }, { concept: 'activityFee', total: 3000 }, { concept: 'trialClass', total: 3000 }],
        operationsByConcept: [{ concept: 'socialFee', count: 1 }, { concept: 'activityFee', count: 1 }, { concept: 'trialClass', count: 1 }],
        byMethod: [{ method: 'cash', total: 7000 }, { method: 'qr', total: 500 }],
        receipts: [
          { receiptNumber: 1, date: '2026-10-05', method: 'cash', total: 4000, concepts: ['socialFee', 'activityFee'], member: { memberNumber: '0001', fullName: 'Lucía Ríos' } },
          { receiptNumber: 2, date: '2026-10-05', method: 'qr', total: 500, concepts: ['socialFee'], member: { memberNumber: '0002', fullName: 'Ana Gómez' } },
          { receiptNumber: 3, date: '2026-10-05', method: 'cash', total: 3000, concepts: ['trialClass'], payer: { fullName: 'Nora Díaz' } },
        ],
        issued: { first: 1, last: 3, count: 3 },
      }),
    });
    const user = userEvent.setup();
    render(<ReportsView />);

    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-10-05' } });
    await user.click(screen.getByRole('button', { name: 'Generar reporte' }));

    const concepts = await screen.findByRole('table', { name: 'Recaudación por concepto' });
    expect(within(concepts).getAllByRole('row').map((row) => row.textContent)).toContain('Clases de prueba140,0 %$ 3.000,00');
    const receipts = screen.getByRole('table', { name: 'Comprobantes del período' });
    expect(within(receipts).getAllByRole('row').map((row) => row.textContent)).toContain('305/10/2026Nora Díaz (clase de prueba)Clases de pruebaEfectivo$ 3.000,00');
  });

  it('shows rentals as the Alquileres concept and names the tenant of a rental receipt as such, not as a trial class', async () => {
    stubApi({
      revenue: buildRevenue({
        total: 54500,
        byConcept: [{ concept: 'socialFee', total: 1500 }, { concept: 'activityFee', total: 3000 }, { concept: 'rental', total: 50000 }],
        operationsByConcept: [{ concept: 'socialFee', count: 1 }, { concept: 'activityFee', count: 1 }, { concept: 'rental', count: 1 }],
        byMethod: [{ method: 'cash', total: 4500 }, { method: 'transfer', total: 50000 }],
        receipts: [
          { receiptNumber: 1, date: '2026-10-05', method: 'cash', total: 4500, concepts: ['socialFee', 'activityFee'], member: { memberNumber: '0001', fullName: 'Lucía Ríos' } },
          { receiptNumber: 3, date: '2026-10-05', method: 'transfer', total: 50000, concepts: ['rental'], payer: { fullName: 'Buffet Sol' } },
        ],
        issued: { first: 1, last: 3, count: 2 },
      }),
    });
    const user = userEvent.setup();
    render(<ReportsView />);

    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-10-05' } });
    await user.click(screen.getByRole('button', { name: 'Generar reporte' }));

    const concepts = await screen.findByRole('table', { name: 'Recaudación por concepto' });
    expect(within(concepts).getAllByRole('row').map((row) => row.textContent)).toContain('Alquileres191,7 %$ 50.000,00');
    const receipts = screen.getByRole('table', { name: 'Comprobantes del período' });
    expect(within(receipts).getAllByRole('row').map((row) => row.textContent)).toContain('305/10/2026Buffet Sol (alquiler)AlquileresTransferencia$ 50.000,00');
  });

  it('shows the camp as the Colonia concept and names the child of its receipt as such', async () => {
    stubApi({
      revenue: buildRevenue({
        total: 120000,
        byConcept: [{ concept: 'camp', total: 120000 }],
        operationsByConcept: [{ concept: 'camp', count: 1 }],
        byMethod: [{ method: 'cash', total: 120000 }],
        receipts: [{ receiptNumber: 4, date: '2026-10-05', method: 'cash', total: 120000, concepts: ['camp'], payer: { fullName: 'Mora Paz' } }],
        issued: { first: 4, last: 4, count: 1 },
      }),
    });
    const user = userEvent.setup();
    render(<ReportsView />);

    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-10-05' } });
    await user.click(screen.getByRole('button', { name: 'Generar reporte' }));

    const receipts = await screen.findByRole('table', { name: 'Comprobantes del período' });
    expect(within(receipts).getAllByRole('row').map((row) => row.textContent)).toContain('405/10/2026Mora Paz (colonia)ColoniaEfectivo$ 120.000,00');
  });

  it('requests the period chosen and shows the range the server worked out', async () => {
    const fetchMock = stubApi({ revenue: buildRevenue({ granularity: 'weekly', from: '2026-10-05', to: '2026-10-11' }) });
    const user = userEvent.setup();
    render(<ReportsView />);

    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-10-07' } });
    await user.selectOptions(screen.getByLabelText('Período'), 'Semanal');
    await user.click(screen.getByRole('button', { name: 'Generar reporte' }));

    expect(await screen.findByText('Del 05/10/2026 al 11/10/2026')).toBeInTheDocument();
    expect(reportCalls(fetchMock)).toEqual(['/api/reports/revenue?granularity=weekly&date=2026-10-07']);
  });

  it('warns instead of printing in silence when a table does not add up to the total', async () => {
    stubApi({ revenue: buildRevenue({ byMethod: [{ method: 'cash', total: 4000 }] }) });
    const user = userEvent.setup();
    render(<ReportsView />);
    await user.click(screen.getByRole('button', { name: 'Generar reporte' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('los totales no coinciden');
    expect(screen.getByRole('alert')).toHaveTextContent('Por medio de pago');
  });

  it('shows no warning, the receipt summary, the signature lines and blank closing lines when everything adds up', async () => {
    stubApi({ revenue: buildRevenue({ annulled: { count: 1, total: 300 }, issued: { first: 1, last: 3, count: 3 } }) });
    const user = userEvent.setup();
    render(<ReportsView issuedBy="Ana Caja" />);
    await user.click(screen.getByRole('button', { name: 'Generar reporte' }));

    await screen.findByTestId('revenue-total');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('del 1 al 3 (3)')).toBeInTheDocument();
    expect(screen.getByText('Emitido por')).toBeInTheDocument();
    expect(screen.getByText('Ana Caja')).toBeInTheDocument();
    const signatures = screen.getByRole('region', { name: 'Firmas' });
    expect(within(signatures).getByText('Responsable de caja')).toBeInTheDocument();
    expect(within(signatures).getByText('Tesorería')).toBeInTheDocument();
    const closing = screen.getByRole('region', { name: 'Cierre de caja' });
    expect(within(closing).getByText('$ 4.000,00')).toBeInTheDocument();
  });

  it('shows annulled payments apart from the total', async () => {
    stubApi({ revenue: buildRevenue({ annulled: { count: 2, total: 1200 } }) });
    const user = userEvent.setup();
    render(<ReportsView />);
    await user.click(screen.getByRole('button', { name: 'Generar reporte' }));

    expect(await screen.findByText('Pagos anulados, no incluidos en el total: 2 por $ 1.200,00')).toBeInTheDocument();
  });

  it('says so when nothing was collected in the period', async () => {
    stubApi({ revenue: buildRevenue({ total: 0, byConcept: [], byMethod: [], receipts: [] }) });
    const user = userEvent.setup();
    render(<ReportsView />);
    await user.click(screen.getByRole('button', { name: 'Generar reporte' }));

    expect(await screen.findByText('No hubo cobros en el período.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows an error with a retry that asks again', async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(jsonResponse(buildRevenue()));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(<ReportsView />);

    await user.click(screen.getByRole('button', { name: 'Generar reporte' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo conectar con el servidor.');
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByTestId('revenue-total')).toHaveTextContent('$ 4.500');
  });
});

describe('ReportsView: discipline settlement', () => {
  async function openSettlement(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('radio', { name: 'Liquidación por disciplina' }));
    await screen.findByRole('option', { name: 'Básquet' });
  }

  it('needs a discipline before it can be generated', async () => {
    stubApi();
    const user = userEvent.setup();
    render(<ReportsView />);
    await openSettlement(user);

    expect(screen.getByRole('button', { name: 'Generar reporte' })).toBeDisabled();
    await user.selectOptions(screen.getByLabelText('Disciplina'), 'Básquet');
    expect(screen.getByRole('button', { name: 'Generar reporte' })).toBeEnabled();
  });

  it('lists name, member number and month, with the fee total, no surcharges and no DNI', async () => {
    const fetchMock = stubApi();
    const user = userEvent.setup();
    render(<ReportsView />);
    await openSettlement(user);

    fireEvent.change(screen.getByLabelText('Mes'), { target: { value: '2026-10' } });
    await user.selectOptions(screen.getByLabelText('Disciplina'), 'Básquet');
    await user.click(screen.getByRole('button', { name: 'Generar reporte' }));

    const table = await screen.findByRole('table', { name: 'Socios de Básquet al día en 10/2026' });
    expect(reportCalls(fetchMock)).toEqual(['/api/reports/discipline-settlement?period=2026-10&disciplineId=disc-1']);
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Nombre', 'N° de socio', 'Mes']);
    expect(within(table).getAllByRole('row').slice(1).map((row) => row.textContent)).toEqual(['Lucía Ríos000110/2026']);
    expect(screen.getByTestId('settlement-fees')).toHaveTextContent('$ 3.000');
    // The club asked to leave the surcharges out of the screen and its PDF (2026-12-29).
    expect(screen.queryByText(/Recargos/)).not.toBeInTheDocument();
    expect(screen.getByText('Clases de prueba (2), 100% para el profesor')).toBeInTheDocument();
    expect(screen.getByTestId('settlement-trial-classes')).toHaveTextContent('$ 2.000');
    expect(screen.getByText('El monto de cuotas incluye todas las cobradas, también las de socios que no figuran en la lista.')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Socios al día' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/dni/i);
  });

  it('shows the discipline\'s part of the classes, and marks who enrolled by class', async () => {
    stubApi({
      settlement: buildSettlement({
        students: [{ memberNumber: '0001', fullName: 'Lucía Ríos', period: '2026-10', classes: 2 }],
        classPasses: { count: 2, total: 20000, disciplineTotal: 12000 },
      }),
    });
    const user = userEvent.setup();
    render(<ReportsView />);
    await openSettlement(user);
    fireEvent.change(screen.getByLabelText('Mes'), { target: { value: '2026-10' } });
    await user.selectOptions(screen.getByLabelText('Disciplina'), 'Básquet');
    await user.click(screen.getByRole('button', { name: 'Generar reporte' }));

    expect(await screen.findByTestId('settlement-class-passes')).toHaveTextContent('$ 12.000');
    expect(screen.getByTestId('settlement-class-passes-club')).toHaveTextContent('$ 8.000');
    // Printed for the teacher: the club's part is on the screen only.
    expect(screen.getByTestId('settlement-class-passes-club').closest('p')).toHaveClass('report-result__total--screen-only');
    expect(screen.getByTestId('settlement-class-passes').closest('p')).not.toHaveClass('report-result__total--screen-only');
    expect(screen.getByRole('row', { name: /Lucía Ríos/ })).toHaveTextContent('10/2026 (2 clases)');
  });

  it('says so when no up-to-date member paid that month', async () => {
    stubApi({ settlement: buildSettlement({ students: [], feeTotal: 0, surchargeTotal: 0 }) });
    const user = userEvent.setup();
    render(<ReportsView />);
    await openSettlement(user);
    await user.selectOptions(screen.getByLabelText('Disciplina'), 'Básquet');
    await user.click(screen.getByRole('button', { name: 'Generar reporte' }));

    expect(await screen.findByText('Ningún socio al día pagó la cuota de esta disciplina en el mes elegido.')).toBeInTheDocument();
  });
});

describe('ReportsView: print and export', () => {
  it('offers neither until a report is shown', () => {
    stubApi();
    render(<ReportsView />);

    expect(screen.queryByRole('button', { name: 'Descargar Excel' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Imprimir o guardar como PDF' })).not.toBeInTheDocument();
  });

  it('downloads the revenue report as Excel with the figures on screen', async () => {
    stubApi();
    const user = userEvent.setup();
    render(<ReportsView />);
    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-10-05' } });
    await user.click(screen.getByRole('button', { name: 'Generar reporte' }));
    await screen.findByTestId('revenue-total');

    await user.click(screen.getByRole('button', { name: 'Descargar Excel' }));

    expect(downloadXlsx).toHaveBeenCalledTimes(1);
    const exported = vi.mocked(downloadXlsx).mock.calls[0]![0];
    expect(exported.fileName).toBe('recaudacion-2026-10-05-al-2026-10-05.xlsx');
    expect(exported.sheets.map((sheet) => sheet.sheet)).toEqual(['Resumen', 'Comprobantes']);
  });

  it('downloads the discipline settlement as Excel', async () => {
    stubApi();
    const user = userEvent.setup();
    render(<ReportsView />);
    await user.click(screen.getByRole('radio', { name: 'Liquidación por disciplina' }));
    await screen.findByRole('option', { name: 'Básquet' });
    fireEvent.change(screen.getByLabelText('Mes'), { target: { value: '2026-10' } });
    await user.selectOptions(screen.getByLabelText('Disciplina'), 'Básquet');
    await user.click(screen.getByRole('button', { name: 'Generar reporte' }));
    await screen.findByTestId('settlement-fees');

    await user.click(screen.getByRole('button', { name: 'Descargar Excel' }));

    expect(vi.mocked(downloadXlsx).mock.calls[0]![0].fileName).toBe('liquidacion-basquet-2026-10.xlsx');
  });

  it('tells the user when the Excel file could not be made', async () => {
    stubApi();
    vi.mocked(downloadXlsx).mockRejectedValueOnce(new Error('boom'));
    const user = userEvent.setup();
    render(<ReportsView />);
    await user.click(screen.getByRole('button', { name: 'Generar reporte' }));
    await screen.findByTestId('revenue-total');

    await user.click(screen.getByRole('button', { name: 'Descargar Excel' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo generar el archivo de Excel. Intente de nuevo.');
  });

  it('opens the browser print dialog, which also saves as PDF', async () => {
    stubApi();
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const user = userEvent.setup();
    render(<ReportsView />);
    await user.click(screen.getByRole('button', { name: 'Generar reporte' }));
    await screen.findByTestId('revenue-total');

    await user.click(screen.getByRole('button', { name: 'Imprimir o guardar como PDF' }));

    expect(print).toHaveBeenCalledTimes(1);
  });

  it('tells the user to keep the default margins so the printed sheet keeps its margins and page numbers', async () => {
    stubApi();
    const user = userEvent.setup();
    render(<ReportsView />);
    await user.click(screen.getByRole('button', { name: 'Generar reporte' }));
    await screen.findByTestId('revenue-total');

    expect(screen.getByRole('button', { name: 'Imprimir o guardar como PDF' })).toHaveAccessibleDescription(
      'En el diálogo de impresión elija Márgenes: Predeterminado, para que el reporte no quede pegado al borde y lleve el número de página.',
    );
  });

  it('titles the printed sheet with the report and the period', async () => {
    stubApi();
    const user = userEvent.setup();
    render(<ReportsView />);
    await user.click(screen.getByRole('button', { name: 'Generar reporte' }));

    expect(await screen.findByRole('heading', { level: 2, name: 'Recaudación diaria' })).toBeInTheDocument();
  });
});

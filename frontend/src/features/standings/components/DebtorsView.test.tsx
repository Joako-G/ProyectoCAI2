import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../members/test/fixtures';
import { buildChange, buildDebtor, buildDebtorList } from '../test/fixtures';
import type { DebtorList } from '../types/standing';
import { DebtorsView } from './DebtorsView';

afterEach(() => vi.unstubAllGlobals());

/** Answers the list for every read, unless `extra` answers the URL first. */
function stubApi(list: DebtorList, extra: (url: string) => Response | undefined = () => undefined) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => extra(String(input)) ?? jsonResponse(list));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('DebtorsView', () => {
  it('shows a loading message, then the decided columns and the row values', async () => {
    stubApi(buildDebtorList([buildDebtor()]));
    render(<DebtorsView canRefresh={false} />);

    expect(screen.getByRole('status')).toHaveTextContent('Cargando los morosos');
    const table = await screen.findByRole('table', { name: 'Socios morosos' });
    const headers = within(table).getAllByRole('columnheader').map((header) => header.textContent);
    expect(headers).toEqual(['N.º de socio', 'Socio', 'Estado', 'Moroso desde', 'Meses vencidos', 'Total adeudado', 'Último pago', 'WhatsApp', 'Historial']);
    const [row] = within(table).getAllByRole('row').slice(1);
    expect(row).toHaveTextContent('101');
    expect(row).toHaveTextContent('Lucía Prueba');
    expect(row).toHaveTextContent('Moroso');
    expect(row).toHaveTextContent('11/10/2026');
    expect(row).toHaveTextContent('$ 40.000');
    expect(row).toHaveTextContent('05/09/2026');
  });

  it('labels a deregistered member "De baja" and a member who never paid with a dash', async () => {
    stubApi(buildDebtorList([buildDebtor({ standing: 'deregistered', lastPayment: null })]));
    render(<DebtorsView canRefresh={false} />);

    const [row] = (await screen.findAllByRole('row')).slice(1);
    expect(row).toHaveTextContent('De baja');
    expect(within(row!).getByText('—')).toBeInTheDocument();
  });

  it('opens the WhatsApp link in a new tab, and says why there is none when the number is not usable', async () => {
    stubApi(buildDebtorList([buildDebtor(), buildDebtor({ memberId: 'm2', memberNumber: '102', name: 'Otro Socio', link: null, numberIssue: true })]));
    render(<DebtorsView canRefresh={false} />);

    const link = await screen.findByRole('link', { name: /Enviar por WhatsApp a Lucía Prueba/ });
    expect(link).toHaveAttribute('href', 'https://wa.me/5493815550101?text=Hola');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByText('Número no válido')).toBeInTheDocument();
  });

  it('shows when the list was last updated, on the club clock', async () => {
    stubApi(buildDebtorList([buildDebtor()], '2026-11-28T15:00:00.000Z'));
    render(<DebtorsView canRefresh={false} />);

    expect(await screen.findByText('Actualizado el 28/11/2026 12:00')).toBeInTheDocument();
  });

  it('says so before the first run', async () => {
    stubApi(buildDebtorList([], null));
    render(<DebtorsView canRefresh={false} />);

    expect(await screen.findByText('Todavía no se actualizó la lista.')).toBeInTheDocument();
  });

  it('shows an empty state when nobody is a debtor', async () => {
    stubApi(buildDebtorList([]));
    render(<DebtorsView canRefresh={false} />);

    expect(await screen.findByText('No hay socios morosos.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows a Spanish error with a retry when the list cannot be read', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ error: 'internal_error', message: 'Unexpected error' }, 500))
      .mockResolvedValue(jsonResponse(buildDebtorList([buildDebtor()])));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(<DebtorsView canRefresh={false} />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No se pudo cargar la lista de morosos.');
    expect(alert).not.toHaveTextContent('Unexpected error');
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('table', { name: 'Socios morosos' })).toBeInTheDocument();
  });

  it('paginates ten rows per page', async () => {
    const rows = Array.from({ length: 12 }, (_unused, index) => buildDebtor({ memberId: `m${index}`, memberNumber: String(index + 1), name: `Socio ${index + 1}` }));
    stubApi(buildDebtorList(rows));
    const user = userEvent.setup();
    render(<DebtorsView canRefresh={false} />);

    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(11);
    await user.click(screen.getByRole('button', { name: 'Página 2' }));
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3);
  });

  describe('Actualizar ahora', () => {
    it('is not offered without the permission', async () => {
      stubApi(buildDebtorList());
      render(<DebtorsView canRefresh={false} />);

      await screen.findByRole('table');
      expect(screen.queryByRole('button', { name: 'Actualizar ahora' })).not.toBeInTheDocument();
    });

    it('refreshes and then reloads the list', async () => {
      let reads = 0;
      const fetchMock = stubApi(buildDebtorList(), (url) => {
        if (url === '/api/standings/refresh') return jsonResponse({ evaluatedAt: '2026-11-28T16:00:00.000Z', changed: 1 });
        if (url !== '/api/standings/debtors') return undefined;
        reads += 1;
        return jsonResponse(reads === 1
          ? buildDebtorList([buildDebtor()], '2026-11-28T15:00:00.000Z')
          : buildDebtorList([buildDebtor(), buildDebtor({ memberId: 'm2', memberNumber: '102', name: 'Nuevo Moroso' })], '2026-11-28T16:00:00.000Z'));
      });
      const user = userEvent.setup();
      render(<DebtorsView canRefresh />);

      await screen.findByRole('table');
      await user.click(screen.getByRole('button', { name: 'Actualizar ahora' }));

      expect(await screen.findByText('Nuevo Moroso')).toBeInTheDocument();
      expect(screen.getByText('Actualizado el 28/11/2026 13:00')).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledWith('/api/standings/refresh', { method: 'POST' });
    });

    it('disables the button while it works and shows a Spanish error when it fails, keeping the list', async () => {
      let finish!: () => void;
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === '/api/standings/refresh') {
          await new Promise<void>((resolve) => { finish = resolve; });
          return jsonResponse({ error: 'internal_error', message: 'C:\\secret' }, 500);
        }
        return jsonResponse(buildDebtorList());
      });
      vi.stubGlobal('fetch', fetchMock);
      const user = userEvent.setup();
      render(<DebtorsView canRefresh />);

      await screen.findByRole('table');
      await user.click(screen.getByRole('button', { name: 'Actualizar ahora' }));
      expect(screen.getByRole('button', { name: 'Actualizando…' })).toBeDisabled();
      finish();

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('No se pudo actualizar la lista. Intente de nuevo.');
      expect(alert).not.toHaveTextContent('secret');
      expect(screen.getByRole('table', { name: 'Socios morosos' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Actualizar ahora' })).toBeEnabled();
    });
  });

  describe('history', () => {
    it('opens the standing history of a member, newest first, as date and change', async () => {
      const history = [buildChange({ from: 'debtor', to: 'deregistered', on: '2026-11-20' }), buildChange({ from: null, to: 'up_to_date', on: '2026-10-05' })];
      const fetchMock = stubApi(buildDebtorList(), (url) => (url === '/api/standings/members/member-1/history' ? jsonResponse({ history }) : undefined));
      const user = userEvent.setup();
      render(<DebtorsView canRefresh={false} />);

      await user.click(await screen.findByRole('button', { name: 'Historial de Lucía Prueba' }));

      const dialog = await screen.findByRole('dialog', { name: /Historial de Lucía Prueba/ });
      const rows = (await within(dialog).findAllByRole('row')).slice(1).map((row) => row.textContent);
      expect(rows).toEqual(['20/11/2026Moroso → De baja', '05/10/2026— → Al día']);
      expect(fetchMock).toHaveBeenCalledWith('/api/standings/members/member-1/history', expect.anything());
    });

    it('says so when the member has no changes, and closes with the button', async () => {
      stubApi(buildDebtorList(), (url) => (url.endsWith('/history') ? jsonResponse({ history: [] }) : undefined));
      const user = userEvent.setup();
      render(<DebtorsView canRefresh={false} />);

      await user.click(await screen.findByRole('button', { name: 'Historial de Lucía Prueba' }));
      expect(await screen.findByText('Todavía no hay cambios registrados.')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Cerrar' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    it('shows a Spanish error when the history cannot be read', async () => {
      stubApi(buildDebtorList(), (url) => (url.endsWith('/history') ? jsonResponse({ error: 'internal_error', message: 'Unexpected error' }, 500) : undefined));
      const user = userEvent.setup();
      render(<DebtorsView canRefresh={false} />);

      await user.click(await screen.findByRole('button', { name: 'Historial de Lucía Prueba' }));
      const dialog = await screen.findByRole('dialog');
      expect(await within(dialog).findByRole('alert')).toHaveTextContent('No se pudo cargar el historial.');
    });
  });
});

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../members/test/fixtures';
import { buildDueSoonList, buildDueSoonNotice, buildNoticeList } from '../test/fixtures';
import type { DueSoonList } from '../types/notice';
import { NoticesView } from './NoticesView';

afterEach(() => vi.unstubAllGlobals());

function stubLists(dueSoon: DueSoonList) {
  const fetchMock = vi.fn(async (url: string) => jsonResponse(url.includes('/due-soon') ? dueSoon : buildNoticeList()));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const requested = (fetchMock: ReturnType<typeof stubLists>) => fetchMock.mock.calls.map(([url]) => url);

async function openDueSoon() {
  const user = userEvent.setup();
  render(<NoticesView />);
  await user.click(screen.getByRole('tab', { name: 'Próximos a vencer' }));
  return user;
}

describe('NoticesView due-soon tab', () => {
  it('opens on the debt notices and reads the due-soon list only when its tab is chosen', async () => {
    const fetchMock = stubLists(buildDueSoonList());
    const user = userEvent.setup();
    render(<NoticesView />);

    expect(screen.getByRole('tab', { name: 'Con deuda' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('table', { name: 'Socios con deuda' })).toBeInTheDocument();
    expect(requested(fetchMock)).toEqual(['/api/notices/debt']);

    await user.click(screen.getByRole('tab', { name: 'Próximos a vencer' }));

    expect(screen.getByRole('tab', { name: 'Próximos a vencer' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('table', { name: 'Socios con el mes por vencer' })).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Socios con deuda' })).not.toBeInTheDocument();
    expect(requested(fetchMock)).toContain('/api/notices/due-soon');

    await user.click(screen.getByRole('tab', { name: 'Con deuda' }));
    expect(await screen.findByRole('table', { name: 'Socios con deuda' })).toBeInTheDocument();
  });

  it('shows each pending member with the total, the recipient and the WhatsApp link', async () => {
    stubLists(buildDueSoonList());
    await openDueSoon();

    const table = await screen.findByRole('table', { name: 'Socios con el mes por vencer' });
    const [row] = within(table).getAllByRole('row').slice(1);
    expect(row).toHaveTextContent('102');
    expect(row).toHaveTextContent('Mateo Prueba');
    expect(row).toHaveTextContent('$ 40.000');
    expect(row).toHaveTextContent('El propio socio · 3815550102');
    const link = within(row!).getByRole('link', { name: 'Enviar por WhatsApp a Mateo Prueba' });
    expect(link).toHaveAttribute('href', 'https://wa.me/5493815550102?text=Hola');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByRole('heading', { name: 'Avisos de próximo vencimiento: vence el 10/11/2026' })).toBeInTheDocument();
  });

  it('shows a correction notice and no link when the number cannot be used', async () => {
    stubLists(buildDueSoonList({ rows: [buildDueSoonNotice({ link: null, numberIssue: true })] }));
    await openDueSoon();

    expect(await screen.findByText(/Número de WhatsApp no válido/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Enviar por WhatsApp/ })).not.toBeInTheDocument();
  });

  it('says when the notices open while the window has not started', async () => {
    stubLists(buildDueSoonList({ asOf: '2026-11-07', open: false, rows: [] }));
    await openDueSoon();

    expect(await screen.findByText('Los avisos se habilitan del 08/11 al 10/11.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('points to the debt notices once the due date has passed', async () => {
    stubLists(buildDueSoonList({ asOf: '2026-11-11', open: false, rows: [] }));
    await openDueSoon();

    expect(await screen.findByText('El plazo venció el 10/11. Quienes no pagaron figuran en Con deuda.')).toBeInTheDocument();
  });

  it('shows an empty state when nobody is pending inside the window', async () => {
    stubLists(buildDueSoonList({ rows: [] }));
    await openDueSoon();

    expect(await screen.findByText('No hay socios pendientes de pago este mes.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows an error with a retry that loads the list again', async () => {
    let attempts = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (!url.includes('/due-soon')) return jsonResponse(buildNoticeList());
      attempts += 1;
      return attempts === 1 ? jsonResponse({ error: 'internal_error', message: 'boom' }, 500) : jsonResponse(buildDueSoonList());
    }));
    const user = await openDueSoon();

    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudieron cargar los avisos');
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('table', { name: 'Socios con el mes por vencer' })).toBeInTheDocument();
  });
});

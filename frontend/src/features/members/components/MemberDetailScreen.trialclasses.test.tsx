import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildAccount, buildTrialClass } from '../../payments/test/fixtures';
import { buildMember, jsonResponse } from '../test/fixtures';
import type { Member } from '../types/member';
import { MemberDetailScreen } from './MemberDetailScreen';

afterEach(() => vi.unstubAllGlobals());

// The member of the fixtures has DNI 30123456.
const TRIAL_URL = '/api/payments/trial-classes?dni=30123456';

function stubApi(member: Member, trialClasses: () => Response | Promise<Response>) {
  const fetchMock = vi.fn(async (url: string) => {
    if (url === TRIAL_URL) return trialClasses();
    if (url === '/api/payments/members/member-1') return jsonResponse([]);
    if (url === '/api/payments/members/member-1/account') return jsonResponse(buildAccount());
    if (url.startsWith('/api/scholarships')) return jsonResponse([]);
    return jsonResponse(member);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const catalog = { state: { phase: 'ready' as const, disciplines: [] }, retry: () => undefined };

function renderScreen(props: { canReadPayments?: boolean }) {
  render(
    <MemoryRouter>
      <MemberDetailScreen id="member-1" today="2026-10-05" catalog={catalog} canWrite onBack={() => undefined} onEdit={() => undefined} {...props} />
    </MemoryRouter>,
  );
}

const trialCalls = (fetchMock: ReturnType<typeof stubApi>) => fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/payments/trial-classes'));

describe('MemberDetailScreen trial classes', () => {
  it('lists the trial classes of the member DNI newest first with date, discipline, teacher, amount, state and PDF', async () => {
    const older = buildTrialClass({ id: 'trial-1', receiptNumber: 9, date: '2026-09-14', disciplineName: 'Judo', teacherName: 'Ana Ríos', amount: 2500, method: 'qr' });
    const newer = buildTrialClass({ id: 'trial-2', receiptNumber: 12, date: '2026-10-02', annulment: { reason: 'Error de carga', by: 'user-1', at: '2026-10-02T16:00:00.000Z' } });
    const fetchMock = stubApi(buildMember(), () => jsonResponse([older, newer]));
    renderScreen({ canReadPayments: true });

    const section = await screen.findByRole('region', { name: 'Clases de prueba' });
    const rows = await within(section).findAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(within(rows[1]!).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['02/10/2026', 'Básquet', 'Marcos Peña', '$ 3.000', 'AnuladaMotivo: Error de carga', 'Descargar PDF']);
    expect(within(rows[2]!).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['14/09/2026', 'Judo', 'Ana Ríos', '$ 2.500', 'Vigente', 'Descargar PDF']);
    expect(within(rows[2]!).getByRole('link', { name: 'Descargar PDF' })).toHaveAttribute('href', '/api/payments/trial-classes/trial-1/receipt.pdf');
    expect(trialCalls(fetchMock)).toHaveLength(1);
  });

  it('shows nothing when the DNI has no trial classes', async () => {
    const fetchMock = stubApi(buildMember(), () => jsonResponse([]));
    renderScreen({ canReadPayments: true });

    await screen.findByRole('region', { name: 'Historial de pagos' });
    await vi.waitFor(() => expect(trialCalls(fetchMock)).toHaveLength(1));
    await screen.findByText('Todavía no hay pagos registrados.');
    expect(screen.queryByRole('region', { name: 'Clases de prueba' })).not.toBeInTheDocument();
  });

  it('does not ask for trial classes without permission to read payments', async () => {
    const fetchMock = stubApi(buildMember(), () => jsonResponse([buildTrialClass()]));
    renderScreen({ canReadPayments: false });

    await screen.findByRole('heading', { name: /Lucía Ríos/ });
    expect(trialCalls(fetchMock)).toHaveLength(0);
    expect(screen.queryByRole('region', { name: 'Clases de prueba' })).not.toBeInTheDocument();
  });

  it('reports one short line when the read fails and keeps the rest of the record', async () => {
    stubApi(buildMember(), () => jsonResponse({ message: 'boom' }, 500));
    renderScreen({ canReadPayments: true });

    const section = await screen.findByRole('region', { name: 'Clases de prueba' });
    expect(within(section).getByText('El servidor no pudo completar la consulta.')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Historial de pagos' })).toBeInTheDocument();
  });
});

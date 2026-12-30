import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildAccount } from '../../payments/test/fixtures';
import type { MemberAccount } from '../../payments/types/payment';
import { buildMember, jsonResponse } from '../test/fixtures';
import { MemberDetailScreen } from './MemberDetailScreen';

afterEach(() => vi.unstubAllGlobals());

function renderScreen(account: () => Response, preview: () => Response = () => jsonResponse({ lines: [], total: 0 })) {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith('/account')) return account();
    if (url === '/api/payments/preview') return preview();
    if (url.startsWith('/api/payments') || url.startsWith('/api/scholarships')) return jsonResponse([]);
    return jsonResponse(buildMember());
  });
  vi.stubGlobal('fetch', fetchMock);
  render(
    <MemoryRouter>
      <MemberDetailScreen id="member-1" today="2026-12-30" catalog={{ state: { phase: 'ready', disciplines: [] }, retry: () => undefined }} canWrite canReadPayments onBack={() => undefined} onEdit={() => undefined} />
    </MemoryRouter>,
  );
}

const accountWith = (overrides: Partial<MemberAccount>) => () => jsonResponse(buildAccount(overrides));

describe('MemberDetailScreen deactivation history', () => {
  it('keeps the debt of each deactivation, month by month, with the day the member came back', async () => {
    renderScreen(
      accountWith({
        deactivations: [
          {
            on: '2026-11-28',
            reason: 'Dejó de venir',
            lines: [
              { kind: 'socialFee', period: '2026-10', amount: 25000 },
              { kind: 'activityFee', period: '2026-10', disciplineId: 'disc-1', amount: 25000 },
              { kind: 'activitySurcharge', period: '2026-10', disciplineId: 'disc-1', amount: 7000 },
              { kind: 'socialFee', period: '2026-11', amount: 25000 },
            ],
            total: 82000,
            returnedOn: '2027-04-05',
          },
        ],
      }),
    );
    const section = within(await screen.findByRole('region', { name: 'Historial de bajas' }));
    const row = section.getAllByRole('row')[1]!;
    for (const text of ['28/11/2026', 'Dejó de venir', '05/04/2027']) expect(within(row).getByText(text)).toBeInTheDocument();
    expect(within(row).getAllByRole('listitem').map((item) => item.textContent?.replace(/\s/g, ' '))).toEqual(['10/2026: $ 57.000', '11/2026: $ 25.000']);
    expect(row).toHaveTextContent(/82\.000/);
  });

  it('shows no history for a member who was never deactivated', async () => {
    renderScreen(accountWith({}));
    await screen.findByRole('region', { name: 'Cuenta' });
    await screen.findByText('Todavía no hay pagos registrados.');
    expect(screen.queryByRole('region', { name: 'Historial de bajas' })).not.toBeInTheDocument();
  });
});

describe('MemberDetailScreen deactivation dialog', () => {
  const owed = [{ period: '2026-11', concepts: [{ kind: 'socialFee' as const, period: '2026-11' }] }];

  it('says how much the member owes and that it will not be charged any more', async () => {
    const user = userEvent.setup();
    renderScreen(accountWith({ owed }), () => jsonResponse({ lines: [], total: 25000 }));
    await user.click(await screen.findByRole('button', { name: 'Dar de baja' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(await dialog.findByText(/ya no se le cobra/)).toHaveTextContent(/Debe \$\s?25\.000 \(11\/2026\).*Si vuelve, paga la reinscripción y el mes en que vuelve/);
  });

  it('still lets the secretary deactivate when the debt cannot be read', async () => {
    const user = userEvent.setup();
    renderScreen(accountWith({ owed }), () => jsonResponse({ error: 'internal_error', message: 'down' }, 500));
    await user.click(await screen.findByRole('button', { name: 'Dar de baja' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(await dialog.findByText(/No se pudo calcular lo que debe/)).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Confirmar baja' })).toBeEnabled();
  });
});

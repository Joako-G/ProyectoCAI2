import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildMember, jsonResponse } from '../test/fixtures';
import type { Member } from '../types/member';
import { MemberDetailScreen } from './MemberDetailScreen';

afterEach(() => vi.unstubAllGlobals());

const TODAY = '2026-10-05';
const catalog = { state: { phase: 'ready' as const, disciplines: [] }, retry: () => undefined };
const PAPER = { form: 'paper', givenOn: '2026-09-20', recordedBy: 'u', recordedAt: '2026-10-05T15:00:00.000Z' } as const;

function stubApi(member: Member, consentResponse?: () => Response) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST' && url === `/api/members/${member.id}/consent`) {
      return (consentResponse ?? (() => jsonResponse(buildMember({ id: member.id, consent: PAPER }), 201)))();
    }
    return jsonResponse(member);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderScreen(canWrite = true) {
  const user = userEvent.setup({ delay: null });
  render(<MemberDetailScreen id="member-1" today={TODAY} catalog={catalog} canWrite={canWrite} onBack={() => undefined} onEdit={() => undefined} />);
  return user;
}

const consentCalls = (fetchMock: ReturnType<typeof stubApi>) =>
  fetchMock.mock.calls.filter(([url, init]) => String(url).endsWith('/consent') && init?.method === 'POST');

describe('MemberDetailScreen consent', () => {
  it('records a paper consent from the member record and shows it afterwards', async () => {
    const fetchMock = stubApi(buildMember({ consent: null }));
    const user = renderScreen();

    await user.click(await screen.findByRole('button', { name: 'Registrar consentimiento' }));
    const dialog = screen.getByRole('dialog', { name: 'Registrar consentimiento de Lucía Ríos' });
    await user.click(within(dialog).getByRole('radio', { name: 'Consentimiento en papel' }));
    const date = within(dialog).getByLabelText('Fecha de firma');
    expect(date).toHaveValue(TODAY);
    await user.clear(date);
    await user.type(date, '2026-09-20');
    await user.click(within(dialog).getByRole('button', { name: 'Registrar consentimiento' }));

    expect(await screen.findByText('en papel (firmado el 20/09/2026)')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(JSON.parse(String(consentCalls(fetchMock)[0]![1]!.body))).toEqual({ form: 'paper', givenOn: '2026-09-20' });
  });

  it('records a virtual consent only after the acceptance, with the text version', async () => {
    const fetchMock = stubApi(buildMember({ consent: null }));
    const user = renderScreen();

    await user.click(await screen.findByRole('button', { name: 'Registrar consentimiento' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Registrar consentimiento' }));
    expect(within(dialog).getByText('Elegí cómo se dio el consentimiento.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('radio', { name: 'Consentimiento virtual' }));
    await user.click(within(dialog).getByRole('button', { name: 'Registrar consentimiento' }));
    expect(within(dialog).getByText('Marcá que el socio leyó la información y presta su consentimiento.')).toBeInTheDocument();
    expect(consentCalls(fetchMock)).toHaveLength(0);

    await user.click(within(dialog).getByRole('checkbox', { name: 'El socio leyó la información y presta su consentimiento' }));
    await user.click(within(dialog).getByRole('button', { name: 'Registrar consentimiento' }));

    await screen.findByText(/^en papel/);
    expect(JSON.parse(String(consentCalls(fetchMock)[0]![1]!.body))).toEqual({ form: 'virtual', textVersion: 'draft-2026-11', accepted: true });
  });

  it('tells in Spanish that the member already has a consent, and reloads the record', async () => {
    stubApi(buildMember({ consent: null }), () => jsonResponse({ error: 'conflict', message: 'The member already has a consent' }, 409));
    const user = renderScreen();

    await user.click(await screen.findByRole('button', { name: 'Registrar consentimiento' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: 'Consentimiento en papel' }));
    await user.click(within(dialog).getByRole('button', { name: 'Registrar consentimiento' }));

    expect(await screen.findByText('El socio ya tiene un consentimiento registrado.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows a Spanish message inside the dialog when the server refuses the consent', async () => {
    stubApi(
      buildMember({ consent: null }),
      () => jsonResponse({ error: 'validation_error', message: 'Validation failed', fieldErrors: { consent: 'The date of the signed consent cannot be in the future' } }, 400),
    );
    const user = renderScreen();

    await user.click(await screen.findByRole('button', { name: 'Registrar consentimiento' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: 'Consentimiento en papel' }));
    await user.click(within(dialog).getByRole('button', { name: 'Registrar consentimiento' }));

    expect(await within(dialog).findByText('La fecha de firma no puede ser futura.')).toBeInTheDocument();
  });

  it('does not offer the action to a reader', async () => {
    stubApi(buildMember({ consent: null }));
    renderScreen(false);

    expect(await screen.findByText('Sin consentimiento')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar consentimiento' })).not.toBeInTheDocument();
  });
});

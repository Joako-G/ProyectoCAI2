import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { buildDiscipline } from '../../disciplines/test/fixtures';
import type { Discipline } from '../../disciplines/types/discipline';
import { buildMember } from '../test/fixtures';
import { MemberDetail } from './MemberDetail';

const TODAY = '2026-10-05';

function renderDetail(member = buildMember(), disciplines: Discipline[] = [], canWrite = true) {
  const handlers = {
    onBack: vi.fn(),
    onEdit: vi.fn(),
    onDeactivate: vi.fn(),
    onReactivate: vi.fn(),
    onRecordConsent: vi.fn(),
  };
  const user = userEvent.setup();
  render(<MemberDetail member={member} today={TODAY} disciplines={disciplines} canWrite={canWrite} {...handlers} />);
  return { user, ...handlers };
}

describe('MemberDetail consent', () => {
  it('says how and when a virtual consent was given', () => {
    renderDetail(buildMember({ consent: { form: 'virtual', textVersion: 'draft-2026-11', givenOn: '2026-12-09', recordedBy: 'user-1', recordedAt: '2026-12-09T15:00:00.000Z' } }));

    expect(screen.getByText('Consentimiento').nextElementSibling).toHaveTextContent('virtual (09/12/2026)');
    expect(screen.queryByText('Sin consentimiento')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar consentimiento' })).not.toBeInTheDocument();
  });

  it('says that a paper consent was signed, and when', () => {
    renderDetail(buildMember({ consent: { form: 'paper', givenOn: '2026-09-20', recordedBy: 'user-1', recordedAt: '2026-10-05T15:00:00.000Z' } }));

    expect(screen.getByText('Consentimiento').nextElementSibling).toHaveTextContent('en papel (firmado el 20/09/2026)');
  });

  it('warns about a member without consent and offers to record it', async () => {
    const { user, onRecordConsent } = renderDetail(buildMember({ consent: null }));

    expect(screen.getByText('Sin consentimiento')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Registrar consentimiento' }));
    expect(onRecordConsent).toHaveBeenCalledTimes(1);
  });

  it('shows the warning to a reader but offers no action without the write capability', () => {
    renderDetail(buildMember({ consent: null }), [], false);

    expect(screen.getByText('Sin consentimiento')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar consentimiento' })).not.toBeInTheDocument();
  });
});

describe('MemberDetail', () => {
  it('shows the personal data of an active member', () => {
    renderDetail(buildMember({ email: 'lucia@club.test' }));

    expect(screen.getByRole('heading', { level: 2, name: 'Lucía Ríos' })).toBeInTheDocument();
    expect(screen.getByText('Mayor · 36 años')).toBeInTheDocument();
    expect(screen.getByText('Activo')).toBeInTheDocument();
    // The member number sits in the header with the name; the grid keeps the data to compare or copy.
    expect(screen.getByText('N° 0001')).toBeInTheDocument();
    const facts = {
      DNI: '30123456',
      'Fecha de nacimiento': '15/03/1990',
      'Socio desde': '01/02/2015',
      WhatsApp: '1155551234',
      Email: 'lucia@club.test',
    };
    for (const [term, value] of Object.entries(facts)) {
      expect(screen.getByText(term).nextElementSibling).toHaveTextContent(value);
    }
  });

  it('shows the guardian of a minor and a dash for missing optional data', () => {
    renderDetail(
      buildMember({
        birthDate: '2015-04-01',
        disciplineCategories: { 'disc-1': 'Infantil' },
        guardian: { name: 'Silvia Ríos', contact: '3815442019' },
      }),
    );

    expect(screen.getByText('Tutor').nextElementSibling).toHaveTextContent('Silvia Ríos · 3815442019');
    expect(screen.getByText('Email').nextElementSibling).toHaveTextContent('—');
  });

  it('lists the disciplines of the member with the category held in each', () => {
    renderDetail(buildMember({ disciplineIds: ['disc-1', 'disc-2'] }), [
      buildDiscipline(),
      buildDiscipline({ id: 'disc-2', name: 'Vóley', status: 'inactive' }),
    ]);

    expect(screen.getByText('Disciplinas').nextElementSibling).toHaveTextContent('Básquet (Mayor), Vóley (sin categoría)');
  });

  it('shows the id for a discipline missing from the catalog', () => {
    renderDetail(buildMember({ disciplineIds: ['disc-9'] }));
    expect(screen.getByText('Disciplinas').nextElementSibling).toHaveTextContent('disc-9');
  });

  it('shows a dash for a member without disciplines', () => {
    renderDetail(buildMember({ disciplineIds: [] }));

    expect(screen.getByText('Disciplinas').nextElementSibling).toHaveTextContent('—');
  });

  it('omits the guardian row for an adult without guardian', () => {
    renderDetail();

    expect(screen.queryByText('Tutor')).not.toBeInTheDocument();
  });

  it('does not show deactivation data for an active member', () => {
    renderDetail();

    expect(screen.queryByText(/Motivo/)).not.toBeInTheDocument();
  });

  it('shows the deactivation date and reason for an inactive member', () => {
    renderDetail(
      buildMember({ status: 'inactive', deactivation: { date: '2026-09-30', reason: 'Se mudó de ciudad' } }),
    );

    expect(screen.getByText('Inactivo')).toBeInTheDocument();
    expect(screen.getByText('Fecha de baja').nextElementSibling).toHaveTextContent('30/09/2026');
    expect(screen.getByText('Motivo de la baja').nextElementSibling).toHaveTextContent('Se mudó de ciudad');
  });

  it('offers Dar de baja, not Reactivar, for an active member', async () => {
    const { user, onDeactivate, onEdit, onBack } = renderDetail();

    expect(screen.queryByRole('button', { name: 'Reactivar' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Dar de baja' }));
    await user.click(screen.getByRole('button', { name: 'Editar' }));
    await user.click(screen.getByRole('button', { name: 'Volver al listado' }));

    expect(onDeactivate).toHaveBeenCalledTimes(1);
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('hides every write action when the user cannot write members', () => {
    for (const member of [buildMember(), buildMember({ status: 'inactive', deactivation: { date: '2026-09-30', reason: 'Mudanza' } })]) {
      const { unmount } = render(
        <MemberDetail member={member} today={TODAY} canWrite={false} onBack={vi.fn()} onEdit={vi.fn()} onDeactivate={vi.fn()} onReactivate={vi.fn()} onRecordConsent={vi.fn()} />,
      );

      expect(screen.getByRole('button', { name: 'Volver al listado' })).toBeInTheDocument();
      for (const name of ['Editar', 'Dar de baja', 'Reactivar']) {
        expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
      }
      unmount();
    }
  });

  it('offers Reactivar, not Dar de baja, for an inactive member', async () => {
    const { user, onReactivate } = renderDetail(
      buildMember({ status: 'inactive', deactivation: { date: '2026-09-30', reason: 'Mudanza' } }),
    );

    expect(screen.queryByRole('button', { name: 'Dar de baja' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reactivar' }));

    expect(onReactivate).toHaveBeenCalledTimes(1);
  });
});

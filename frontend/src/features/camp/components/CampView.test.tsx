import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../members/test/fixtures';
import { buildCampSeason } from '../test/fixtures';
import { stubCampApi } from '../test/stub-api';
import { CampView } from './CampView';

afterEach(() => vi.unstubAllGlobals());

describe('CampView', () => {
  it('opens on the enrolled children and switches to the season', async () => {
    stubCampApi({
      'GET /api/camp/season': () => jsonResponse(buildCampSeason()),
      'GET /api/camp/enrollments': () => jsonResponse([]),
      'GET /api/camp/charges': () => jsonResponse([]),
    });
    render(<CampView canManage canReadMedical canCollect canAnnul />);

    expect(screen.getByRole('tab', { name: 'Inscriptos' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('Todavía no hay chicos inscriptos.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Temporada' }));
    expect(screen.getByRole('tab', { name: 'Temporada' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByLabelText('Precio (precio 2)')).toHaveValue('120.000');
    expect(screen.getByRole('button', { name: 'Borrar las fichas médicas de la temporada' })).toBeInTheDocument();
  });

  it('goes back to the list when "Inscriptos" is pressed while a form is open', async () => {
    stubCampApi({
      'GET /api/camp/season': () => jsonResponse(buildCampSeason()),
      'GET /api/camp/enrollments': () => jsonResponse([]),
      'GET /api/camp/charges': () => jsonResponse([]),
    });
    const user = userEvent.setup();
    render(<CampView canManage canReadMedical canCollect canAnnul />);
    await screen.findByText('Todavía no hay chicos inscriptos.');

    await user.click(screen.getByRole('button', { name: 'Nueva inscripción' }));
    expect(screen.getByLabelText('Nombre')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Inscriptos' }));
    expect(await screen.findByText('Todavía no hay chicos inscriptos.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Nombre')).not.toBeInTheDocument();
  });
});

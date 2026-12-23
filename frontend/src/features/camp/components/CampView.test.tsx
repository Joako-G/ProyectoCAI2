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
    expect(await screen.findByText('No hay inscripciones para mostrar.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Temporada' }));
    expect(screen.getByRole('tab', { name: 'Temporada' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByLabelText('Quincena')).toHaveValue('120000');
  });
});

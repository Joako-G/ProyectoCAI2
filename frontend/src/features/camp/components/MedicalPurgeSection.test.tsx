import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../members/test/fixtures';
import { buildCampSeason } from '../test/fixtures';
import { bodyOf, callsTo, stubCampApi, type Handler } from '../test/stub-api';
import { SeasonPanel } from './SeasonPanel';

afterEach(() => vi.unstubAllGlobals());

const PURGE = 'POST /api/camp/season/medical-purge';
const BUTTON = 'Borrar las fichas médicas de la temporada';

function stubApi(purge: Handler = () => jsonResponse({ count: 3 })) {
  return stubCampApi({ 'GET /api/camp/season': () => jsonResponse(buildCampSeason()), [PURGE]: purge });
}

async function openConfirmation() {
  const user = userEvent.setup();
  render(<SeasonPanel canManage canReadMedical />);
  await user.click(await screen.findByRole('button', { name: BUTTON }));
  return user;
}

describe('medical record purge', () => {
  it.each([
    { canManage: false, canReadMedical: true },
    { canManage: true, canReadMedical: false },
  ])('is not offered without both capabilities', async (capabilities) => {
    stubApi();
    render(<SeasonPanel {...capabilities} />);

    await screen.findByLabelText('Precio (precio 2)');
    expect(screen.queryByRole('region', { name: 'Fichas médicas' })).not.toBeInTheDocument();
  });

  it('asks for confirmation first, saying what stays, and sends nothing when cancelled', async () => {
    const fetchMock = stubApi();
    const user = await openConfirmation();

    expect(screen.getByText(/no se puede deshacer/)).toHaveTextContent('Las inscripciones y los cobros se conservan.');
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.getByRole('button', { name: BUTTON })).toBeInTheDocument();
    expect(callsTo(fetchMock, PURGE)).toHaveLength(0);
  });

  it.each([
    [3, 'Se borraron 3 fichas médicas.'],
    [1, 'Se borró 1 ficha médica.'],
    [0, 'No había fichas médicas para borrar.'],
  ])('deletes after confirming and reports the result (%i)', async (count, message) => {
    const fetchMock = stubApi(() => jsonResponse({ count }));
    const user = await openConfirmation();

    await user.click(screen.getByRole('button', { name: 'Confirmar borrado' }));

    expect(await screen.findByRole('status')).toHaveTextContent(message);
    expect(bodyOf(fetchMock, PURGE)).toEqual({ confirm: true });
  });

  it('explains a failure in Spanish and lets try again', async () => {
    stubApi(() => jsonResponse({ error: 'forbidden', message: 'Forbidden' }, 403));
    const user = await openConfirmation();

    await user.click(screen.getByRole('button', { name: 'Confirmar borrado' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No tiene permiso para realizar esta operación.');
    expect(screen.getByRole('button', { name: 'Confirmar borrado' })).toBeEnabled();
  });
});

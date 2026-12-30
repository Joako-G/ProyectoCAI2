import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../members/services/members-api';
import { jsonResponse } from '../../members/test/fixtures';
import { buildScholarship, buildScholarshipType, HALF_COVERAGE, TOTAL_COVERAGE } from '../test/fixtures';
import { coverageLabel, describeScholarshipError, durationLabel, lastMonth, scholarshipState, spanLabel } from '../utils/scholarship-format';
import { formOf, validateScholarshipType } from '../utils/scholarship-validation';
import { MemberScholarshipCard } from './MemberScholarshipCard';
import { ScholarshipsConfig } from './ScholarshipsConfig';

afterEach(() => vi.unstubAllGlobals());

const HALF = buildScholarshipType({ id: 'half', name: 'Media beca', coverage: HALF_COVERAGE, durationMonths: null });

function stubApi(routes: Record<string, () => Response>) {
  const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${String(url)}`;
    const handler = routes[key];
    if (!handler) throw new Error(`Unexpected request: ${key}`);
    return handler();
  });
  vi.stubGlobal('fetch', fetchMock);
  const bodyOf = (key: string) => {
    const call = fetchMock.mock.calls.find(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}` === key);
    return call ? JSON.parse(String(call[1]?.body)) : undefined;
  };
  return { fetchMock, bodyOf };
}

describe('the words of a scholarship', () => {
  it('sums up what it covers, how long it lasts and its months', () => {
    expect(coverageLabel(TOTAL_COVERAGE)).toBe('Todo');
    expect(coverageLabel(HALF_COVERAGE)).toBe('Cuota de actividad 100 %');
    expect(coverageLabel({ ...HALF_COVERAGE, socialFee: { kind: 'amount', value: 5000 } })).toBe('Cuota social $ 5.000, Cuota de actividad 100 %');
    expect([1, 6, 12, 9, null].map(durationLabel)).toEqual(['Mensual', 'Semestral', 'Anual', '9 meses', 'Sin vencimiento']);
    expect(spanLabel({ from: '2026-10', through: '2027-09' })).toBe('10/2026 a 09/2027');
    expect(spanLabel({ from: '2026-10', through: null })).toBe('Desde 10/2026, sin vencimiento');
  });

  it('works out the last month across the end of the year', () => {
    expect(lastMonth('2026-12', 1)).toBe('2026-12');
    expect(lastMonth('2026-01', 12)).toBe('2026-12');
    expect(lastMonth('2026-10', 12)).toBe('2027-09');
    expect(lastMonth('2026-10', null)).toBeNull();
  });

  it('tells a scholarship in force from one to come, one that ended and one annulled', () => {
    const at = (period: string, more = {}) => scholarshipState(buildScholarship(more), period);
    expect([at('2026-09'), at('2026-10'), at('2027-09'), at('2027-10'), at('2026-10', { annulledAt: '2026-10-02T00:00:00Z' })]).toEqual(['upcoming', 'current', 'current', 'ended', 'annulled']);
  });

  it('explains a refusal in Spanish', () => {
    const conflict = (message: string) => describeScholarshipError(new ApiError(409, 'conflict', message));
    expect(conflict('The member already has a scholarship in some of those months')).toBe('El socio ya tiene una beca en alguno de esos meses.');
    expect(conflict('A scholarship with this name already exists')).toBe('Ya existe una beca con ese nombre.');
  });
});

describe('validating a kind of scholarship', () => {
  it('needs a name, something covered and a possible duration', () => {
    expect(Object.keys(validateScholarshipType({ ...formOf(), duration: 'other' }).errors)).toEqual(['name', 'coverage', 'months']);
    const form = formOf(HALF);
    expect(validateScholarshipType({ ...form, coverage: { ...form.coverage, socialFee: { kind: 'percent', value: '101' } } }).errors.socialFee).toBeDefined();
  });

  it('keeps a kind as it was when nothing is changed', () => {
    for (const type of [HALF, buildScholarshipType({ durationMonths: 9 })]) {
      const { name, coverage, durationMonths, surcharge } = type;
      expect(validateScholarshipType(formOf(type)).input).toEqual({ name, coverage, durationMonths, surcharge });
    }
  });
});

describe('ScholarshipsConfig', () => {
  const lists = { 'GET /api/scholarships/types': () => jsonResponse([buildScholarshipType(), HALF]), 'GET /api/scholarships': () => jsonResponse([buildScholarship(), buildScholarship({ id: 'old', memberName: 'Ana Paz', through: '2026-10' })]) };

  it('lists the kinds and the members who hold one now', async () => {
    stubApi(lists);
    render(<ScholarshipsConfig canWrite period="2026-12" />);
    const types = await screen.findByRole('table', { name: 'Tipos de beca' });
    expect(within(types).getByRole('row', { name: /Media beca Cuota de actividad 100 % Sin vencimiento/ })).toBeInTheDocument();
    const scholars = screen.getByRole('table', { name: 'Socios becados' });
    expect(within(scholars).getByText('Lucía Ríos')).toBeInTheDocument();
    expect(within(scholars).queryByText('Ana Paz')).not.toBeInTheDocument();
  });

  it('creates a kind by percentage and by fixed amount, without surcharge', async () => {
    const { bodyOf } = stubApi({ ...lists, 'POST /api/scholarships/types': () => jsonResponse(HALF, 201) });
    const user = userEvent.setup({ delay: null });
    render(<ScholarshipsConfig canWrite period="2026-12" />);
    await user.click(await screen.findByRole('button', { name: 'Nueva beca' }));
    await user.type(screen.getByLabelText('Nombre'), 'Beca chica');
    await user.clear(screen.getByLabelText('Cuota de actividad'));
    await user.type(screen.getByLabelText('Cuota de actividad'), '50');
    await user.selectOptions(screen.getByLabelText('Cómo se cubre: Cuota social'), 'amount');
    await user.type(screen.getByLabelText('Cuota social'), '5000');
    await user.selectOptions(screen.getByLabelText('Vencimiento'), 'Mensual');
    await user.click(screen.getByLabelText('Cobrar recargo si paga tarde'));
    await user.click(screen.getByRole('button', { name: 'Crear beca' }));
    expect(bodyOf('POST /api/scholarships/types')).toEqual({
      name: 'Beca chica',
      coverage: {
        enrollment: { kind: 'percent', value: 0 },
        socialFee: { kind: 'amount', value: 5000 },
        activityFee: { kind: 'percent', value: 50 },
        carnetReplacement: { kind: 'percent', value: 0 },
      },
      durationMonths: 1,
      surcharge: false,
    });
  });

  it('offers no change to who can only read', async () => {
    stubApi(lists);
    render(<ScholarshipsConfig canWrite={false} period="2026-12" />);
    await screen.findByRole('table', { name: 'Tipos de beca' });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('MemberScholarshipCard', () => {
  const LIST = 'GET /api/scholarships?memberId=member-1';
  const TYPES = { 'GET /api/scholarships/types?status=active': () => jsonResponse([buildScholarshipType(), HALF]) };

  function setup(routes: Record<string, () => Response>, canWrite = true) {
    const api = stubApi(routes);
    const onChanged = vi.fn();
    render(<MemberScholarshipCard memberId="member-1" memberName="Lucía Ríos" period="2026-12" canWrite={canWrite} onChanged={onChanged} />);
    return { ...api, onChanged, user: userEvent.setup({ delay: null }) };
  }

  it('grants a scholarship with the months its kind lasts, and says the account changed', async () => {
    const { user, bodyOf, onChanged } = setup({ [LIST]: () => jsonResponse([]), ...TYPES, 'POST /api/scholarships': () => jsonResponse(buildScholarship(), 201) });
    await user.click(await screen.findByRole('button', { name: 'Otorgar beca' }));
    expect(await screen.findByLabelText('Último mes')).toHaveValue('2027-11');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Otorgar beca' }));
    expect(bodyOf('POST /api/scholarships')).toEqual({ memberId: 'member-1', typeId: 'total', from: '2026-12', through: '2027-11' });
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('warns about a past first month and lets the secretary drop the expiry', async () => {
    const { user, bodyOf } = setup({ [LIST]: () => jsonResponse([]), ...TYPES, 'POST /api/scholarships': () => jsonResponse(buildScholarship(), 201) });
    await user.click(await screen.findByRole('button', { name: 'Otorgar beca' }));
    fireEvent.change(await screen.findByLabelText('Primer mes'), { target: { value: '2026-10' } });
    expect(screen.getByLabelText('Último mes')).toHaveValue('2027-09');
    expect(screen.getByText(/desde 10\/2026 deja de deberse/)).toBeInTheDocument();
    await user.click(screen.getByLabelText('Sin vencimiento'));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Otorgar beca' }));
    expect(bodyOf('POST /api/scholarships')).toMatchObject({ from: '2026-10', through: null });
  });

  it('keeps the dialog open with the reason when the server refuses', async () => {
    const { user, onChanged } = setup({
      [LIST]: () => jsonResponse([buildScholarship()]),
      ...TYPES,
      'POST /api/scholarships': () => jsonResponse({ error: 'conflict', message: 'The member already has a scholarship in some of those months' }, 409),
    });
    await user.click(await screen.findByRole('button', { name: 'Otorgar beca' }));
    await screen.findByLabelText('Primer mes');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Otorgar beca' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('El socio ya tiene una beca en alguno de esos meses.');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('ends a scholarship with the chosen last month, and annuls one', async () => {
    const { user, bodyOf, fetchMock } = setup({
      [LIST]: () => jsonResponse([buildScholarship()]),
      'POST /api/scholarships/grant-1/end': () => jsonResponse(buildScholarship()),
      'POST /api/scholarships/grant-1/annul': () => jsonResponse(buildScholarship()),
    });
    await user.click(await screen.findByRole('button', { name: 'Finalizar' }));
    await user.click(screen.getByRole('button', { name: 'Finalizar beca' }));
    expect(bodyOf('POST /api/scholarships/grant-1/end')).toEqual({ through: '2026-12' });
    await user.click(await screen.findByRole('button', { name: 'Anular' }));
    await user.click(screen.getByRole('button', { name: 'Anular beca' }));
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain('/api/scholarships/grant-1/annul');
  });

  it('shows past scholarships in one line and no buttons to who cannot write', async () => {
    setup({ [LIST]: () => jsonResponse([buildScholarship({ through: '2026-11' })]) }, false);
    expect(await screen.findByText('Beca total, 10/2026 a 11/2026 (terminada)')).toBeInTheDocument();
    expect(screen.getByText('No tiene beca.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

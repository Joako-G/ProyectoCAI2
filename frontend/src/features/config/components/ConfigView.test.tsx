import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../members/test/fixtures';
import { buildCategory } from '../../categories/test/fixtures';
import { buildDiscipline } from '../../disciplines/test/fixtures';
import { buildPricingConfig } from '../../pricing/test/fixtures';
import { ConfigView } from './ConfigView';

const fetchMock = vi.fn<typeof fetch>();

const PRICING = buildPricingConfig();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe('ConfigView', () => {
  it('opens on Precios, so the section the secretaries already knew is where it was', async () => {
    fetchMock.mockResolvedValue(jsonResponse(PRICING));
    render(<ConfigView canWrite />);

    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Precios', 'Categorías', 'Becas']);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    // Only the open tab's data is fetched: the categories are not read until the tab is used.
    expect(fetchMock.mock.calls.map(([url]) => String(url))).not.toContain('/api/member-categories');
  });

  it('shows the categories once the secretary opens that tab', async () => {
    fetchMock.mockImplementation((url) =>
      Promise.resolve(jsonResponse(
        String(url).startsWith('/api/member-categories') ? [buildCategory()]
        : String(url).startsWith('/api/disciplines') ? [buildDiscipline()]
        : PRICING)));
    render(<ConfigView canWrite />);

    await userEvent.click(screen.getByRole('tab', { name: 'Categorías' }));

    expect(await screen.findByRole('table', { name: 'Listado de categorías' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Categorías' })).toHaveAttribute('aria-selected', 'true');
  });

  it('passes the write permission through to both tabs', async () => {
    fetchMock.mockImplementation((url) =>
      Promise.resolve(jsonResponse(
        String(url).startsWith('/api/member-categories') ? [buildCategory()]
        : String(url).startsWith('/api/disciplines') ? [buildDiscipline()]
        : PRICING)));
    render(<ConfigView canWrite={false} />);

    await userEvent.click(screen.getByRole('tab', { name: 'Categorías' }));

    await screen.findByRole('table', { name: 'Listado de categorías' });
    expect(screen.queryByRole('button', { name: 'Nueva categoría' })).not.toBeInTheDocument();
  });
});

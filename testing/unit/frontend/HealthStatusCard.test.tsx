import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { HealthReport } from '../../../src/shared/types/healthChecks';

// PLX-295/PLX-323: Home shows a card only when something needs attention; Settings › System › Status lists every check.

const getHealthChecks = vi.fn();
vi.mock('../../../src/shared/utils/apiClient', () => ({
  apiClient: { getHealthChecks: (...args: unknown[]) => getHealthChecks(...args) },
}));

let isAdmin = true;
vi.mock('../../../src/features/authentication/AuthContext', () => ({
  useAuth: () => ({ user: { username: 'dave', isAdmin } }),
}));

import { HealthStatusCard } from '../../../src/features/requests/components/HealthStatusCard';
import { StatusSettings } from '../../../src/features/settings/components/StatusSettings';
import { __resetHealthChecksForTests } from '../../../src/shared/hooks/useHealthChecks';

const at = '2026-11-16T03:00:00.000Z';
const report = (overrides: Partial<HealthReport> = {}): HealthReport => ({
  checkedAt: at,
  checks: [
    { id: 'plex', label: 'Plex', state: 'ok', message: 'Connected.', fixPath: null, checkedAt: at },
    { id: 'radarr', label: 'Radarr', state: 'off', message: 'Not used.', fixPath: null, checkedAt: at },
  ],
  ...overrides,
});

describe('HealthStatusCard', () => {
  beforeEach(() => {
    getHealthChecks.mockReset();
    __resetHealthChecksForTests();
    isAdmin = true;
  });

  it('shows nothing when nothing is wrong', async () => {
    getHealthChecks.mockResolvedValue(report());
    const { container } = render(<MemoryRouter><HealthStatusCard /></MemoryRouter>);
    await waitFor(() => expect(getHealthChecks).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText(/All good/)).not.toBeInTheDocument();
  });

  it('lists problems with a fix link and leaves out unused checks', async () => {
    getHealthChecks.mockResolvedValue(report({
      checks: [
        { id: 'tmdb', label: 'TMDB', state: 'problem', message: 'TMDB rejected the API key.', fixPath: '/settings/connections/metadata', checkedAt: at },
        { id: 'radarr', label: 'Radarr', state: 'off', message: 'Not used.', fixPath: null, checkedAt: at },
      ],
    }));
    render(<MemoryRouter><HealthStatusCard /></MemoryRouter>);
    expect(await screen.findByText('1 thing needs attention')).toBeInTheDocument();
    expect(screen.getByText('TMDB rejected the API key.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Fix TMDB' })).toHaveAttribute('href', '/settings/connections/metadata');
    expect(screen.queryByText('Radarr')).not.toBeInTheDocument();
  });

  it('shows nothing before the first run', async () => {
    getHealthChecks.mockResolvedValue({ checkedAt: null, checks: [] });
    const { container } = render(<MemoryRouter><HealthStatusCard /></MemoryRouter>);
    await waitFor(() => expect(getHealthChecks).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('shows nothing and fetches nothing for non-admins', () => {
    isAdmin = false;
    const { container } = render(<MemoryRouter><HealthStatusCard /></MemoryRouter>);
    expect(container).toBeEmptyDOMElement();
    expect(getHealthChecks).not.toHaveBeenCalled();
  });
});

describe('StatusSettings', () => {
  beforeEach(() => {
    getHealthChecks.mockReset();
    __resetHealthChecksForTests();
  });

  it('lists checks in use as rows, names unused ones in one line, and re-runs on Check now', async () => {
    getHealthChecks.mockResolvedValue(report());
    render(<MemoryRouter><StatusSettings /></MemoryRouter>);
    expect(await screen.findByText('Plex')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Not used' })).not.toBeInTheDocument();
    expect(screen.getByTestId('status-unused')).toHaveTextContent('Not used on this server: Radarr.');

    fireEvent.click(screen.getByRole('button', { name: 'Check now' }));
    await waitFor(() => expect(getHealthChecks).toHaveBeenLastCalledWith(true));
  });
});

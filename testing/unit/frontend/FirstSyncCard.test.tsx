import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// PLX-355: Home shows the first Plex library sync until it finishes.

const get = vi.fn();
const post = vi.fn();
vi.mock('../../../src/shared/utils/apiClient', () => ({
  apiClient: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
  },
}));

let isAdmin = true;
vi.mock('../../../src/features/authentication/AuthContext', () => ({
  useAuth: () => ({ user: { username: 'dave', isAdmin } }),
}));

import { FirstSyncCard, type FirstSyncStatus } from '../../../src/features/requests/components/FirstSyncCard';

const base: FirstSyncStatus = {
  enabled: true, syncing: false, progress: null, completed: false,
  lastRunAt: null, lastRunHadErrors: false, movies: 0, shows: 0,
};
const renderCard = () => render(<MemoryRouter><FirstSyncCard /></MemoryRouter>);

describe('FirstSyncCard', () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    isAdmin = true;
  });

  it('shows progress while the first sync runs', async () => {
    get.mockResolvedValue({ ...base, syncing: true, progress: { phase: 'movies', done: 450, total: 1800 } });
    renderCard();
    expect(await screen.findByText('Reading your Plex library')).toBeInTheDocument();
    expect(screen.getByText('Movies: 450 of 1,800')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
    expect(get).toHaveBeenCalledWith('/api/plex-sync/first-run', { cache: false });
  });

  it('offers to start a sync that has not run', async () => {
    get.mockResolvedValue(base);
    post.mockReturnValue(new Promise(() => {}));
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Start now' }));
    expect(post).toHaveBeenCalledWith('/api/plex-sync/sync');
  });

  it('links to Settings when sync is off', async () => {
    get.mockResolvedValue({ ...base, enabled: false });
    renderCard();
    expect(await screen.findByText('Plex library sync is off')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Turn it on in Settings' })).toHaveAttribute('href', '/settings/connections/plex');
    expect(screen.queryByRole('button', { name: 'Start now' })).not.toBeInTheDocument();
  });

  it('says when it finishes, and can be dismissed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      get.mockResolvedValueOnce({ ...base, syncing: true, progress: { phase: 'shows', done: 90, total: 93 } })
        .mockResolvedValue({ ...base, completed: true, movies: 1814, shows: 93 });
      renderCard();
      expect(await screen.findByText('TV shows: 90 of 93')).toBeInTheDocument();
      await vi.advanceTimersByTimeAsync(3100);
      expect(await screen.findByText('Your Plex library is ready')).toBeInTheDocument();
      expect(screen.getByText(/1,814 movies and 93 shows/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
      expect(screen.queryByTestId('first-sync-card')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('stays hidden when the library was already synced', async () => {
    get.mockResolvedValue({ ...base, completed: true, movies: 10, shows: 2 });
    renderCard();
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(screen.queryByTestId('first-sync-card')).not.toBeInTheDocument();
  });

  it('shows nothing to non-admins and fetches nothing', () => {
    isAdmin = false;
    renderCard();
    expect(screen.queryByTestId('first-sync-card')).not.toBeInTheDocument();
    expect(get).not.toHaveBeenCalled();
  });
});

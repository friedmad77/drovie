import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Capabilities } from '../../../src/shared/types/capabilities';

/**
 * Features that need an integration show a "not set up" prompt instead of a
 * result nobody computed. Admins get a link to the right Settings section;
 * everyone else is told who can fix it.
 */

const auth = { user: { isAdmin: true } as { isAdmin: boolean } | null };
vi.mock('../../../src/features/authentication/AuthContext', () => ({
  useAuth: () => auth,
}));

let capabilities: Capabilities | null = null;
vi.mock('../../../src/shared/hooks/useCapabilities', () => ({
  useCapabilities: () => capabilities,
  invalidateCapabilities: vi.fn(),
}));

vi.mock('../../../src/shared/hooks/useViewportDetection', () => ({
  useViewportDetection: () => ({ isMobile: false, isTablet: false, isDesktop: true }),
}));

import { SetupPrompt } from '../../../src/shared/components/ui/SetupPrompt';
import { RequestProcessingModal } from '../../../src/shared/components/modals/RequestProcessingModal';

const allOn: Capabilities = {
  torrentSearch: true, downloads: true, ratings: true, artwork: true,
  trakt: true, aiSummaries: true, plexSync: true, email: true,
};

const steps = [
  { id: 'request', label: 'Submitting request...', status: 'completed' as const },
  { id: 'availability', label: 'Checking torrent availability...', status: 'completed' as const },
];

function renderModal(
  torrentAvailability: { count: number; healthScore: number; bestQuality: string | null; bestSeeders: number } | null,
  mediaType?: 'movie' | 'tv',
) {
  return render(
    <MemoryRouter>
      <RequestProcessingModal
        isOpen
        movieTitle="Fight Club"
        mediaType={mediaType}
        steps={steps}
        torrentAvailability={torrentAvailability}
        isComplete
        onClose={() => {}}
      />
    </MemoryRouter>,
  );
}

describe('SetupPrompt', () => {
  beforeEach(() => {
    auth.user = { isAdmin: true };
  });

  it('gives admins a link to the Settings section', () => {
    render(
      <MemoryRouter>
        <SetupPrompt title="Torrent search isn't set up" message="Needs Jackett." settingsPath="/settings/integrations/jackett" actionLabel="Set up Jackett" />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Set up Jackett' })).toHaveAttribute('href', '/settings/integrations/jackett');
  });

  it('tells everyone else their admin can turn it on, with no link', () => {
    auth.user = { isAdmin: false };
    render(
      <MemoryRouter>
        <SetupPrompt title="Torrent search isn't set up" message="Needs Jackett." settingsPath="/settings/integrations/jackett" actionLabel="Set up Jackett" />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText(/Your server admin can turn it on/)).toBeInTheDocument();
  });
});

describe('RequestProcessingModal without torrent search', () => {
  beforeEach(() => {
    auth.user = { isAdmin: true };
  });

  it('drops the availability step and explains why instead of "no torrents found"', () => {
    capabilities = { ...allOn, torrentSearch: false };
    renderModal(null);
    expect(screen.queryByText('Checking torrent availability...')).toBeNull();
    expect(screen.queryByText(/No torrents found/)).toBeNull();
    expect(screen.getByText('No availability check')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Set up Jackett' })).toBeInTheDocument();
  });

  it('shows the real result when torrent search is set up', () => {
    capabilities = allOn;
    renderModal({ count: 4, healthScore: 3, bestQuality: '1080p', bestSeeders: 40 });
    expect(screen.getByText('Excellent Availability!')).toBeInTheDocument();
    expect(screen.queryByText('No availability check')).toBeNull();
  });

  it('keeps the normal flow while the status is unknown, without a spinner that never ends', () => {
    capabilities = null;
    renderModal(null);
    expect(screen.getByText('Checking torrent availability...')).toBeInTheDocument();
    expect(screen.queryByText('Checking Torrent Availability...')).toBeNull();
    expect(screen.queryByText('No availability check')).toBeNull();
  });
});

describe('RequestProcessingModal when Radarr or Sonarr downloads', () => {
  beforeEach(() => {
    auth.user = { isAdmin: true };
  });

  it('says Sonarr handles a TV request instead of "No availability check"', () => {
    capabilities = { ...allOn, torrentSearch: false, downloadWith: { movies: 'none', tv: 'sonarr' } };
    renderModal(null, 'tv');
    expect(screen.getByText('Sonarr handles this')).toBeInTheDocument();
    expect(screen.queryByText('No availability check')).toBeNull();
    expect(screen.queryByText('Checking torrent availability...')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Set up Jackett' })).toBeNull();
  });

  it('hides a Jackett count for a movie Radarr downloads, even with Jackett set up', () => {
    capabilities = { ...allOn, downloadWith: { movies: 'radarr', tv: 'putio' } };
    renderModal({ count: 0, healthScore: 0, bestQuality: null, bestSeeders: 0 }, 'movie');
    expect(screen.getByText('Radarr handles this')).toBeInTheDocument();
    expect(screen.queryByText('Limited Availability')).toBeNull();
  });

  it('keeps the put.io flow for the other media type', () => {
    capabilities = { ...allOn, torrentSearch: false, downloadWith: { movies: 'putio', tv: 'sonarr' } };
    renderModal(null, 'movie');
    expect(screen.getByText('No availability check')).toBeInTheDocument();
    expect(screen.queryByText(/handles this/)).toBeNull();
  });
});

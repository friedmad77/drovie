/**
 * PersonFilmography badge regression guards.
 *
 * PersonFilmography merges Plex availability and request status onto each
 * credit before handing it to FilmographyEntry, which reads the snake_case
 * `is_available_on_plex` / `request_status` keys. That contract is invisible
 * to TypeScript: the merge is an object spread, so a camelCase key is accepted
 * as an excess property and the badge silently never renders. It regressed
 * exactly that way once. These tests assert the rendered output, not the shape.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PersonFilmography } from '../PersonFilmography';
import type { PersonCredits } from '../../../../shared/types';

const availabilityMap = new Map<string, boolean>();
let movieRequestStatus: string | null = null;
let tvRequestStatus: string | null = null;
let movieReadySources: { count: number; healthScore: number } | null = null;

vi.mock(
  '../../hooks/useFilmographyPlexAvailability',
  () => ({
    useFilmographyPlexAvailability: () => ({
      availabilityMap,
      isLoading: false,
    }),
  })
);

// FilmographyEntry only needs a click handler from this hook; the real one
// requires the DetailsDrawer provider tree, which is irrelevant to badges.
vi.mock('../../../../shared/hooks/useDetailsNavigation', () => ({
  useDetailsNavigation: () => ({
    navigateToContent: vi.fn(),
  }),
}));

vi.mock('../../../../shared/contexts/RequestContext', () => ({
  useRequests: () => ({
    getMovieRequestStatus: () => movieRequestStatus,
    getMovieReadySources: () => movieReadySources,
  }),
}));

vi.mock('../../../tv-shows/contexts/UnifiedTVShowContext', () => ({
  useTVShowRequests: () => ({
    getTVShowRequestStatus: () => tvRequestStatus,
  }),
}));

const credits: PersonCredits = {
  cast: [
    {
      id: 550,
      title: 'Fight Club',
      media_type: 'movie',
      release_date: '1999-10-15',
      character: 'Narrator',
    },
    {
      id: 1399,
      name: 'Game of Thrones',
      media_type: 'tv',
      first_air_date: '2011-04-17',
      character: 'Ned',
    },
  ],
  crew: [],
};

const renderFilmography = () =>
  render(
    <MemoryRouter>
      <PersonFilmography credits={credits} />
    </MemoryRouter>
  );

beforeEach(() => {
  availabilityMap.clear();
  movieRequestStatus = null;
  tvRequestStatus = null;
  movieReadySources = null;
});

describe('PersonFilmography status badges', () => {
  it('renders the "On Plex" badge for a credit the availability hook reports as available', () => {
    availabilityMap.set('movie-550', true);

    renderFilmography();

    // Fails if the merge writes camelCase isAvailableOnPlex instead of
    // is_available_on_plex -- FilmographyEntry would read undefined.
    expect(screen.getByText('On Plex')).toBeInTheDocument();
  });

  it('does not render the "On Plex" badge when the credit is not available', () => {
    availabilityMap.set('movie-550', false);

    renderFilmography();

    expect(screen.queryByText('On Plex')).not.toBeInTheDocument();
  });

  it('renders the request-status badge for a requested movie credit', () => {
    movieRequestStatus = 'wanted';

    renderFilmography();

    expect(screen.getByText('Approved')).toBeInTheDocument();
  });

  it('renders Ready to download for a wanted movie with sources', () => {
    movieRequestStatus = 'wanted';
    movieReadySources = { count: 3, healthScore: 2 };

    renderFilmography();

    expect(screen.getByText('Ready to download')).toBeInTheDocument();
    expect(screen.queryByText('Approved')).not.toBeInTheDocument();
  });

  it('renders the request-status badge for a requested TV credit', () => {
    tvRequestStatus = 'acquiring';

    renderFilmography();

    expect(screen.getByText('Downloading')).toBeInTheDocument();
  });

  it('renders no status badges when nothing is available or requested', () => {
    renderFilmography();

    expect(screen.queryByText('On Plex')).not.toBeInTheDocument();
    expect(screen.queryByText('Approved')).not.toBeInTheDocument();
    expect(screen.queryByText('Downloading')).not.toBeInTheDocument();
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { NewlyAvailableModal } from '../NewlyAvailableModal';
import type { AvailableTitle } from '../../../types';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

const makeMovie = (overrides: Partial<AvailableTitle> = {}): AvailableTitle => ({
  id: 'req-1',
  mediaType: 'movie',
  tmdbId: 550,
  title: 'Fight Club',
  overview: 'A ticking-time-bomb insomniac.',
  posterPath: '/poster.jpg',
  backdropPath: '/backdrop.jpg',
  year: 1999,
  availableAt: '2026-04-21T12:00:00Z',
  ...overrides,
});

const makeTv = (overrides: Partial<AvailableTitle> = {}): AvailableTitle => ({
  id: 'show-99',
  mediaType: 'tv',
  tmdbId: 1399,
  title: 'Game of Thrones',
  overview: 'Seven noble families.',
  posterPath: '/got-poster.jpg',
  backdropPath: '/got-backdrop.jpg',
  year: 2011,
  availableAt: '2026-04-22T01:00:00Z',
  ...overrides,
});

const renderModal = (props: Partial<Parameters<typeof NewlyAvailableModal>[0]> = {}) => {
  const onDismiss = vi.fn();
  const utils = render(
    <MemoryRouter>
      <NewlyAvailableModal
        isOpen={props.isOpen ?? true}
        requests={props.requests ?? [makeMovie()]}
        onDismiss={props.onDismiss ?? onDismiss}
      />
    </MemoryRouter>
  );
  return { ...utils, onDismiss };
};

describe('NewlyAvailableModal', () => {
  beforeEach(() => {
    mockNavigate.mockReset();
  });

  it('renders nothing when closed', () => {
    const { container } = renderModal({ isOpen: false });
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when there are no requests', () => {
    const { container } = renderModal({ requests: [] });
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the active title, release year, and Now available badge', () => {
    renderModal();
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-label', 'Newly available on Plex');
    expect(screen.getByRole('heading', { name: 'Fight Club' })).toBeInTheDocument();
    expect(screen.getByText('1999')).toBeInTheDocument();
    expect(screen.getByText(/now available on plex/i)).toBeInTheDocument();
  });

  it('renders the poster with the TMDB URL derived from posterPath', () => {
    renderModal();
    const poster = screen.getByAltText('Fight Club poster') as HTMLImageElement;
    expect(poster.src).toContain('image.tmdb.org/t/p/');
    expect(poster.src).toContain('/poster.jpg');
  });

  it('routes movies to /movie/:tmdbId on Watch now', () => {
    const onDismiss = vi.fn();
    renderModal({ onDismiss });
    fireEvent.click(screen.getByRole('button', { name: /watch now/i }));
    expect(mockNavigate).toHaveBeenCalledWith('/movie/550');
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('routes TV titles to /tv/:tmdbId on Watch now', () => {
    renderModal({ requests: [makeTv()] });
    fireEvent.click(screen.getByRole('button', { name: /watch now/i }));
    expect(mockNavigate).toHaveBeenCalledWith('/tv/1399');
  });

  it('renders the TV show poster and title', () => {
    renderModal({ requests: [makeTv()] });
    expect(screen.getByRole('heading', { name: 'Game of Thrones' })).toBeInTheDocument();
    const poster = screen.getByAltText('Game of Thrones poster') as HTMLImageElement;
    expect(poster.src).toContain('/got-poster.jpg');
  });

  it('calls onDismiss from both the Dismiss footer button and the X close button', () => {
    const onDismiss = vi.fn();
    renderModal({ onDismiss });
    const dismissButtons = screen.getAllByRole('button', { name: /dismiss/i });
    expect(dismissButtons).toHaveLength(2);
    dismissButtons.forEach(btn => fireEvent.click(btn));
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });

  it('hides carousel controls with a single item', () => {
    renderModal();
    expect(screen.queryByRole('button', { name: /^next$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^previous$/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/^1 of 1$/)).not.toBeInTheDocument();
  });

  it('paginates between multiple items (mixed movies + TV) and shows a counter', () => {
    const requests = [
      makeMovie({ id: 'a', tmdbId: 1, title: 'Movie A' }),
      makeTv({ id: 'b', tmdbId: 2, title: 'Show B' }),
      makeMovie({ id: 'c', tmdbId: 3, title: 'Movie C' }),
    ];
    renderModal({ requests });

    expect(screen.getByRole('heading', { name: 'Movie A' })).toBeInTheDocument();
    expect(screen.getByText('1 of 3')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByRole('heading', { name: 'Show B' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /watch now/i }));
    expect(mockNavigate).toHaveBeenCalledWith('/tv/2');
  });

  it('dismisses when Escape is pressed', () => {
    const onDismiss = vi.fn();
    renderModal({ onDismiss });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

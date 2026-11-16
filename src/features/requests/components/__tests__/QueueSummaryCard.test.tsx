import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueueSummaryCard } from '../QueueSummaryCard';

/** The Home "Requests need you" card: the shimmer sweeps across the whole summary line. */

let movies: Array<{ status: string; torrentAvailability?: { count?: number } | null }> = [];

vi.mock('../../../authentication/AuthContext', () => ({
  useAuth: () => ({ user: { isAdmin: true } }),
}));
vi.mock('../../../../shared/contexts/RequestContext', () => ({
  useRequests: () => ({ requests: movies }),
}));
vi.mock('../../../tv-shows/hooks/useEpisodeRequests', () => ({
  useEpisodeRequests: () => ({ episodeRequests: [] }),
}));

const renderCard = () =>
  render(
    <MemoryRouter>
      <QueueSummaryCard />
    </MemoryRouter>,
  );

describe('QueueSummaryCard', () => {
  beforeEach(() => {
    movies = [];
  });

  it('shimmers the whole summary line', () => {
    movies = [
      { status: 'pending' },
      { status: 'wanted', torrentAvailability: { count: 3 } },
      { status: 'wanted', torrentAvailability: { count: 1 } },
    ];
    renderCard();
    const items = screen.getByTestId('queue-summary-items');
    expect(items).toHaveClass('text-shimmer');
    expect(items).toHaveTextContent('1 to approve · 2 ready to download');
  });

  it('shimmers a single item without a separator', () => {
    movies = [{ status: 'pending' }];
    renderCard();
    const items = screen.getByTestId('queue-summary-items');
    expect(items).toHaveClass('text-shimmer');
    expect(items).toHaveTextContent('1 to approve');
    expect(items).not.toHaveTextContent('·');
  });

  it('renders nothing when the queue is empty', () => {
    const { container } = renderCard();
    expect(container).toBeEmptyDOMElement();
  });
});

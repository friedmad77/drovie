import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const user = { username: 'dave', isAdmin: false };
vi.mock('../../../src/features/authentication/AuthContext', () => ({
  useAuth: () => ({ user }),
}));

import { RequestStats } from '../../../src/features/admin/components/RequestStats';

const respond = (body: unknown) =>
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(body), { status: 200 }));

describe('RequestStats empty state', () => {
  beforeEach(() => {
    globalThis.IntersectionObserver = class {
      observe() {} disconnect() {} unobserve() {} takeRecords() { return []; }
    } as unknown as typeof IntersectionObserver;
  });
  afterEach(() => vi.restoreAllMocks());

  it('explains the section and links to Discover when nothing is requested', async () => {
    respond({ statusBreakdown: [], topGenres: [], monthlyRequests: [], dailyRequests: [] });
    render(<MemoryRouter><RequestStats /></MemoryRouter>);
    expect(await screen.findByText('No requests yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Find something to request/ })).toHaveAttribute('href', '/discover');
  });

  it('shows the real cards once there are requests', async () => {
    respond({
      statusBreakdown: [{ status: 'available', count: 2 }],
      topGenres: [{ genre_id: 28, count: 2 }],
      monthlyRequests: [],
      dailyRequests: [{ date: '2026-11-15', count: 2 }],
    });
    render(<MemoryRouter><RequestStats /></MemoryRouter>);
    expect(await screen.findByText('Popular Genres')).toBeInTheDocument();
    expect(screen.getByText('Action')).toBeInTheDocument();
    expect(screen.queryByTestId('request-stats-empty')).not.toBeInTheDocument();
  });
});

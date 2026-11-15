import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const getTVEpisodeRequests = vi.fn();
const approveEpisodeRequests = vi.fn();
const declineEpisodeRequests = vi.fn();
vi.mock('../../../../shared/utils/apiClient', () => ({
  __esModule: true,
  default: {
    getTVEpisodeRequests: (...args: unknown[]) => getTVEpisodeRequests(...args),
    approveEpisodeRequests: (...args: unknown[]) => approveEpisodeRequests(...args),
    declineEpisodeRequests: (...args: unknown[]) => declineEpisodeRequests(...args),
  },
}));

let mockUser: { isAdmin: boolean } | null = { isAdmin: true };
vi.mock('../../../authentication/AuthContext', () => ({ useAuth: () => ({ user: mockUser }) }));
vi.mock('../../../../shared/contexts/ServerEventsContext', () => ({ useServerEvents: () => ({ subscribe: () => () => {} }) }));

import { TvApprovalQueue } from '../TvApprovalQueue';
import { describeEpisodes } from '../../utils/describeEpisodes';

const ep = (id: string, season: number, episode: number, status = 'pending', requestedBy = 'bob') => ({
  id, status, requestedBy, requestedAt: '2026-11-14T10:00:00Z', seasonNumber: season, episodeNumber: episode,
  tvshow: { id: 1396, name: 'Breaking Bad', poster_path: null },
});

beforeEach(() => {
  vi.clearAllMocks();
  mockUser = { isAdmin: true };
  getTVEpisodeRequests.mockResolvedValue([ep('11', 1, 1), ep('12', 1, 2), ep('13', 1, 3), ep('14', 2, 5), ep('15', 3, 1, 'wanted')]);
});

describe('describeEpisodes', () => {
  it('collapses runs per season', () => {
    expect(describeEpisodes([
      { seasonNumber: 2, episodeNumber: 5 }, { seasonNumber: 1, episodeNumber: 3 },
      { seasonNumber: 1, episodeNumber: 1 }, { seasonNumber: 1, episodeNumber: 2 },
      { seasonNumber: 1, episodeNumber: 7 },
    ])).toBe('S1E1–E3, E7, S2E5');
  });

  it('handles a single episode and duplicates', () => {
    expect(describeEpisodes([{ seasonNumber: 4, episodeNumber: 2 }, { seasonNumber: 4, episodeNumber: 2 }])).toBe('S4E2');
  });
});

describe('TvApprovalQueue', () => {
  it("groups one requester's pending episodes of a show into one row", async () => {
    render(<TvApprovalQueue />);
    expect(await screen.findByText('TV waiting for approval (1)')).toBeInTheDocument();
    expect(screen.getByText('S1E1–E3, S2E5')).toBeInTheDocument();
    expect(screen.getByText(/4 episodes/)).toBeInTheDocument();
  });

  it('gives each requester their own row', async () => {
    getTVEpisodeRequests.mockResolvedValue([ep('11', 1, 1), ep('21', 1, 1, 'pending', 'amy')]);
    render(<TvApprovalQueue />);
    expect(await screen.findByText('TV waiting for approval (2)')).toBeInTheDocument();
  });

  it('renders nothing for non-admins, without fetching', () => {
    mockUser = { isAdmin: false };
    const { container } = render(<TvApprovalQueue />);
    expect(container).toBeEmptyDOMElement();
    expect(getTVEpisodeRequests).not.toHaveBeenCalled();
  });

  it('approves all of the row\'s episodes and refreshes', async () => {
    approveEpisodeRequests.mockResolvedValue({ shows: [{ showTitle: 'Breaking Bad', requestIds: ['11', '12', '13', '14'] }] });
    render(<TvApprovalQueue />);
    await userEvent.click(await screen.findByRole('button', { name: 'Approve Breaking Bad' }));
    expect(approveEpisodeRequests).toHaveBeenCalledWith(['11', '12', '13', '14']);
    await waitFor(() => expect(getTVEpisodeRequests).toHaveBeenCalledTimes(2));
  });

  it("shows Sonarr's error on the row", async () => {
    approveEpisodeRequests.mockResolvedValue({ shows: [{ showTitle: 'Breaking Bad', requestIds: [], error: 'Sonarr rejected the API key.' }] });
    render(<TvApprovalQueue />);
    await userEvent.click(await screen.findByRole('button', { name: 'Approve Breaking Bad' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sonarr rejected the API key.');
  });

  it('declines with a reason', async () => {
    declineEpisodeRequests.mockResolvedValue({ requestIds: ['11', '12', '13', '14'] });
    render(<TvApprovalQueue />);
    await userEvent.click(await screen.findByRole('button', { name: 'Decline Breaking Bad' }));
    await userEvent.type(await screen.findByRole('textbox'), 'Not on this server');
    const confirm = screen.getAllByRole('button').find(b => /reject|decline/i.test(b.textContent ?? '') && !b.getAttribute('aria-label'));
    await userEvent.click(confirm!);
    await waitFor(() => expect(declineEpisodeRequests).toHaveBeenCalledWith(['11', '12', '13', '14'], 'Not on this server'));
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const approveMovieRequest = vi.fn();
vi.mock('../../../../shared/utils/apiClient', () => ({
  __esModule: true,
  default: { approveMovieRequest: (...args: unknown[]) => approveMovieRequest(...args) },
}));

let mockUser: { isAdmin: boolean } | null = { isAdmin: true };
vi.mock('../../../authentication/AuthContext', () => ({ useAuth: () => ({ user: mockUser }) }));

const fetchRequests = vi.fn().mockResolvedValue(undefined);
const updateRequestStatus = vi.fn().mockResolvedValue(undefined);
let mockRequests: unknown[] = [];
vi.mock('../../../../shared/contexts/RequestContext', () => ({
  useRequests: () => ({ requests: mockRequests, fetchRequests, updateRequestStatus }),
}));

import { ApprovalQueue } from '../ApprovalQueue';

const req = (id: string, status: string, title: string) => ({
  id, status, requestedBy: 'bob', requestedAt: '2026-11-14T10:00:00Z',
  movie: { id: Number(id), title, poster_path: null, release_date: '1999-03-31' },
});

beforeEach(() => {
  vi.clearAllMocks();
  mockUser = { isAdmin: true };
  mockRequests = [req('1', 'pending', 'The Matrix'), req('2', 'wanted', 'Heat')];
});

describe('ApprovalQueue', () => {
  it('lists only requests waiting for approval', () => {
    render(<ApprovalQueue />);
    expect(screen.getByText('Waiting for approval (1)')).toBeInTheDocument();
    expect(screen.getByText('The Matrix')).toBeInTheDocument();
    expect(screen.queryByText('Heat')).not.toBeInTheDocument();
  });

  it('renders nothing for non-admins or an empty queue', () => {
    mockUser = { isAdmin: false };
    const { container, rerender } = render(<ApprovalQueue />);
    expect(container).toBeEmptyDOMElement();
    mockUser = { isAdmin: true };
    mockRequests = [];
    rerender(<ApprovalQueue />);
    expect(container).toBeEmptyDOMElement();
  });

  it('approves through the API and refreshes', async () => {
    approveMovieRequest.mockResolvedValue({ status: 'wanted' });
    render(<ApprovalQueue />);
    await userEvent.click(screen.getByRole('button', { name: 'Approve The Matrix' }));
    expect(approveMovieRequest).toHaveBeenCalledWith('1');
    await waitFor(() => expect(fetchRequests).toHaveBeenCalled());
  });

  it("shows Radarr's error on the row when approval fails", async () => {
    approveMovieRequest.mockRejectedValue(new Error('Radarr rejected the API key.'));
    render(<ApprovalQueue />);
    await userEvent.click(screen.getByRole('button', { name: 'Approve The Matrix' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Radarr rejected the API key.');
    expect(fetchRequests).not.toHaveBeenCalled();
  });

  it('declines with a reason', async () => {
    render(<ApprovalQueue />);
    await userEvent.click(screen.getByRole('button', { name: 'Decline The Matrix' }));
    const reason = await screen.findByRole('textbox');
    await userEvent.type(reason, 'Not on this server');
    const confirm = screen.getAllByRole('button').find(b => /reject|decline/i.test(b.textContent ?? '') && !b.getAttribute('aria-label'));
    await userEvent.click(confirm!);
    await waitFor(() => expect(updateRequestStatus).toHaveBeenCalledWith('1', 'rejected', 'Not on this server'));
  });
});

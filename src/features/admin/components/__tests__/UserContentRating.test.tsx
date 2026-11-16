import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { UserContentRating } from '../UserContentRating';

// PLX-291: the per-person age-rating cap on the Users page.

describe('UserContentRating', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows No limit when the person has no cap', () => {
    render(<UserContentRating userId={7} value={null} onSaved={vi.fn()} onError={vi.fn()} />);
    expect(screen.getByLabelText('Highest age rating')).toHaveValue('');
    expect(screen.queryByText(/Unrated titles/)).toBeNull();
  });

  it('saves a new cap', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
    const onSaved = vi.fn();
    render(<UserContentRating userId={7} value={null} onSaved={onSaved} onError={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Highest age rating'), { target: { value: 'PG' } });
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(7, 'PG'));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/users/7/content-rating');
    expect(JSON.parse(init.body)).toEqual({ maxRating: 'PG' });
  });

  it('clears a cap with null', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
    const onSaved = vi.fn();
    render(<UserContentRating userId={7} value="PG-13" onSaved={onSaved} onError={vi.fn()} />);
    expect(screen.getByText(/Unrated titles are hidden too/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Highest age rating'), { target: { value: '' } });
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(7, null));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ maxRating: null });
  });

  it('reports the server error', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'User not found' }) });
    const onError = vi.fn();
    render(<UserContentRating userId={7} value={null} onSaved={vi.fn()} onError={onError} />);
    fireEvent.change(screen.getByLabelText('Highest age rating'), { target: { value: 'R' } });
    await waitFor(() => expect(onError).toHaveBeenCalledWith('User not found'));
  });
});

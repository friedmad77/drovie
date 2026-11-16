import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { UserRequestLimits } from '../UserRequestLimits';

// PLX-291: per-person weekly limits on the Users page.

describe('UserRequestLimits', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  const renderLimits = (props: Partial<React.ComponentProps<typeof UserRequestLimits>> = {}) => {
    const onSaved = vi.fn();
    const onError = vi.fn();
    render(
      <UserRequestLimits
        userId={7}
        movies={null}
        tv={2}
        defaults={{ movies: 3, tv: null }}
        onSaved={onSaved}
        onError={onError}
        {...props}
      />
    );
    return { onSaved, onError };
  };

  it('shows the default as a placeholder and the person’s own limit as a value', () => {
    renderLimits();
    expect(screen.getByLabelText('Movies per week')).toHaveAttribute('placeholder', 'Default 3');
    expect(screen.getByLabelText('Movies per week')).toHaveValue(null);
    expect(screen.getByLabelText('TV seasons per week')).toHaveValue(2);
    expect(screen.getByLabelText('TV seasons per week')).toHaveAttribute('placeholder', 'No limit');
  });

  it('saves a new limit on blur', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
    const { onSaved } = renderLimits();
    const input = screen.getByLabelText('Movies per week');
    fireEvent.change(input, { target: { value: '5' } });
    fireEvent.blur(input);
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(7, 'movies', 5));
    expect(fetchMock).toHaveBeenCalledWith('/api/users/7/request-limits', expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ movies: 5 }),
    }));
  });

  it('clearing the field goes back to the default', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
    const { onSaved } = renderLimits();
    const input = screen.getByLabelText('TV seasons per week');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(7, 'tv', null));
    expect(fetchMock.mock.calls[0][1].body).toBe(JSON.stringify({ tv: null }));
  });

  it('does not save an unchanged value', () => {
    renderLimits();
    fireEvent.blur(screen.getByLabelText('TV seasons per week'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a bad number and restores the field', () => {
    const { onError } = renderLimits();
    const input = screen.getByLabelText('TV seasons per week');
    fireEvent.change(input, { target: { value: '2.5' } });
    fireEvent.blur(input);
    expect(onError).toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(input).toHaveValue(2);
  });

  it('restores the field when the save fails', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'nope' }) });
    const { onError, onSaved } = renderLimits();
    const input = screen.getByLabelText('Movies per week');
    fireEvent.change(input, { target: { value: '4' } });
    fireEvent.blur(input);
    await waitFor(() => expect(onError).toHaveBeenCalledWith('nope'));
    expect(onSaved).not.toHaveBeenCalled();
    expect(input).toHaveValue(null);
  });
});

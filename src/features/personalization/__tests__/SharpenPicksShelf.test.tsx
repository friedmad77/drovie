import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const getRateQueue = vi.fn();
const postTasteSignals = vi.fn();
const deleteTasteSignal = vi.fn();
vi.mock('../services/tasteApi', () => ({
  getRateQueue: (...args: unknown[]) => getRateQueue(...args),
  postTasteSignals: (...args: unknown[]) => postTasteSignals(...args),
  deleteTasteSignal: (...args: unknown[]) => deleteTasteSignal(...args),
  getExplicitMarks: vi.fn().mockResolvedValue({ likedTmdbIds: [], dislikedTmdbIds: [] }),
}));
vi.mock('../../authentication/AuthContext', () => ({ useAuth: () => ({ user: { id: 42 } }) }));

import { SharpenPicksShelf } from '../components/SharpenPicksShelf';

const item = (tmdbId: number, mediaType: 'movie' | 'tv' = 'movie') => ({
  tmdbId, mediaType, title: `Title ${tmdbId}`, year: 2024, posterPath: `/${tmdbId}.jpg`,
});

const four = (start: number) => [item(start), item(start + 1), item(start + 2), item(start + 3)];
const DAY = 24 * 60 * 60 * 1000;

const renderShelf = (onRefreshPicks = vi.fn()) =>
  render(<MemoryRouter><SharpenPicksShelf onRefreshPicks={onRefreshPicks} /></MemoryRouter>);

describe('SharpenPicksShelf', () => {
  beforeEach(() => {
    // The global setup stubs localStorage with no-ops; skips need a real one.
    const store = new Map<string, string>();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      writable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
        clear: () => store.clear(),
      },
    });
    getRateQueue.mockReset();
    postTasteSignals.mockReset().mockResolvedValue({ accepted: 1 });
    deleteTasteSignal.mockReset().mockResolvedValue({ deleted: 1 });
  });

  it('renders nothing when there is nothing to rate', async () => {
    getRateQueue.mockResolvedValue({ items: [] });
    const { container } = renderShelf();
    await waitFor(() => expect(getRateQueue).toHaveBeenCalled());
    expect(container.querySelector('[data-testid="sharpen-picks-shelf"]')).toBeNull();
  });

  it('sends an explicit like and counts it', async () => {
    getRateQueue.mockResolvedValue({ items: [item(1001), item(1002, 'tv'), item(1003), item(1004)] });
    renderShelf();
    fireEvent.click(await screen.findByRole('button', { name: 'Liked Title 1001' }));

    await waitFor(() => expect(postTasteSignals).toHaveBeenCalledWith([
      { tmdbId: 1001, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1.0 },
    ]));
    expect(screen.getByText('1 of 4 done')).toBeInTheDocument();
    expect(screen.getByText('TV · Watched')).toBeInTheDocument();
  });

  it('merges the pair onto the pick and folds Skip away', async () => {
    getRateQueue.mockResolvedValue({ items: four(1101) });
    renderShelf();
    const like = await screen.findByRole('button', { name: 'Liked Title 1101' });
    expect(screen.getAllByRole('button', { name: 'Skip' })).toHaveLength(4);
    fireEvent.click(like);

    await waitFor(() => expect(like).toHaveAttribute('aria-pressed', 'true'));
    // The pick wiggles and the other thumb tucks under it, still reachable to swap.
    await waitFor(() => expect(like.querySelector('.motion-safe\\:animate-thumb-wiggle')).not.toBeNull());
    const dislike = screen.getByRole('button', { name: "Didn't like Title 1101" });
    expect(dislike.className).toContain("group-has-[:focus-visible]/rate:opacity-100");
    expect(screen.getAllByRole('button', { name: 'Skip' })).toHaveLength(3);
  });

  it('remembers skips per user and sends them back', async () => {
    getRateQueue.mockResolvedValue({ items: four(2001) });
    renderShelf();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Skip' }))[0]);
    expect(JSON.parse(window.localStorage.getItem('drovie.rateQueue.skipped.42') ?? '[]')).toEqual(['movie:2001']);
    expect(screen.getByRole('button', { name: 'Skipped · Undo' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Skipped · Undo' }));
    expect(JSON.parse(window.localStorage.getItem('drovie.rateQueue.skipped.42') ?? '[]')).toEqual([]);
  });

  it('passes stored skips to the queue request', async () => {
    window.localStorage.setItem('drovie.rateQueue.skipped.42', JSON.stringify(['tv:9']));
    getRateQueue.mockResolvedValue({ items: [] });
    renderShelf();
    await waitFor(() => expect(getRateQueue).toHaveBeenCalledWith(12, ['tv:9']));
  });

  const finishRound = async (first: number) => {
    fireEvent.click(await screen.findByRole('button', { name: `Didn't like Title ${first}` }));
    fireEvent.click(screen.getByRole('button', { name: `Liked Title ${first + 1}` }));
    for (const btn of screen.getAllByRole('button', { name: 'Skip' })) fireEvent.click(btn);
    await screen.findByText('Nice, 2 ratings in.', undefined, { timeout: 2000 });
  };
  const restUntil = () => JSON.parse(window.localStorage.getItem('drovie.rateQueue.schedule.42') ?? '{}').restUntil;

  it('celebrates a finished round and rests the shelf if the user does not refresh', async () => {
    getRateQueue.mockResolvedValue({ items: four(3001) });
    renderShelf();
    await finishRound(3001);
    expect(screen.queryAllByTestId('rate-card')).toHaveLength(0);
    // Resting starts with the finished round, so walking away counts too.
    expect(restUntil() - Date.now()).toBeGreaterThan(3 * DAY - 5000);

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(screen.queryByTestId('sharpen-picks-shelf')).toBeNull(), { timeout: 2500 });
    expect(restUntil()).toBeGreaterThan(Date.now());
  });

  it('deals the next round on refresh and lifts the rest', async () => {
    getRateQueue.mockResolvedValueOnce({ items: four(3101) });
    // The server may still list a title whose mark is landing; it is dropped.
    getRateQueue.mockResolvedValueOnce({ items: [item(3101), item(3201), item(3202)] });
    const onRefreshPicks = vi.fn();
    renderShelf(onRefreshPicks);
    await finishRound(3101);

    fireEvent.click(screen.getByRole('button', { name: 'Refresh my picks' }));
    expect(onRefreshPicks).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: 'Liked Title 3201' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Liked Title 3101' })).toBeNull();
    // A next round shows whatever is left, even under the minimum.
    expect(screen.getAllByTestId('rate-card')).toHaveLength(2);
    expect(screen.getByText('0 of 2 done')).toBeInTheDocument();
    expect(restUntil()).toBeUndefined();
  });

  it('rests when a refresh finds nothing more to rate', async () => {
    getRateQueue.mockResolvedValueOnce({ items: four(3301) });
    getRateQueue.mockResolvedValueOnce({ items: [] });
    renderShelf();
    await finishRound(3301);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh my picks' }));
    await waitFor(() => expect(screen.queryByTestId('sharpen-picks-shelf')).toBeNull(), { timeout: 2500 });
    expect(restUntil()).toBeGreaterThan(Date.now());
  });

  it('just goes, and rests, when everything was skipped', async () => {
    getRateQueue.mockResolvedValue({ items: four(4001) });
    renderShelf();
    for (const btn of await screen.findAllByRole('button', { name: 'Skip' })) fireEvent.click(btn);
    await waitFor(() => expect(screen.queryByTestId('sharpen-picks-shelf')).toBeNull(), { timeout: 2500 });
    expect(screen.queryByText(/ratings in/)).toBeNull();
    expect(restUntil()).toBeGreaterThan(Date.now());
  });

  it('does not rest a round left half done', async () => {
    getRateQueue.mockResolvedValue({ items: four(4101) });
    renderShelf();
    fireEvent.click(await screen.findByRole('button', { name: 'Liked Title 4101' }));
    await new Promise((r) => setTimeout(r, 800));
    expect(window.localStorage.getItem('drovie.rateQueue.schedule.42')).toBeNull();
  });

  it('does not show with 3 or fewer titles', async () => {
    getRateQueue.mockResolvedValue({ items: [item(1), item(2), item(3)] });
    renderShelf();
    await waitFor(() => expect(getRateQueue).toHaveBeenCalled());
    expect(screen.queryByTestId('sharpen-picks-shelf')).toBeNull();
  });

  it('does not even ask while resting, and comes back after', async () => {
    window.localStorage.setItem('drovie.rateQueue.schedule.42', JSON.stringify({ restUntil: Date.now() + DAY }));
    const { unmount } = renderShelf();
    await new Promise((r) => setTimeout(r, 20));
    expect(getRateQueue).not.toHaveBeenCalled();
    unmount();

    window.localStorage.setItem('drovie.rateQueue.schedule.42', JSON.stringify({ restUntil: Date.now() - 1 }));
    getRateQueue.mockResolvedValue({ items: four(7001) });
    renderShelf();
    expect(await screen.findByTestId('sharpen-picks-shelf')).toBeInTheDocument();
  });
});

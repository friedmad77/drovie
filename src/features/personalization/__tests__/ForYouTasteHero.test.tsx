import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const getTasteProfile = vi.fn();
vi.mock('../services/tasteApi', () => ({ getTasteProfile: () => getTasteProfile() }));

const love = (tmdbId: number, posterPath: string | null) => ({
  tmdbId, mediaType: 'movie' as const, title: `Love ${tmdbId}`, year: 2020, posterPath, genreIds: [], kinds: [],
});

const profile = (headline: string | null, loves = [love(1, '/a.jpg'), love(2, null), love(3, '/c.jpg')]) => ({
  structured: { recentLoves: loves },
  summary: headline ? { headline, paragraphs: [], tone: '' } : null,
});

describe('ForYouTasteHero', () => {
  beforeEach(() => {
    vi.resetModules();
    getTasteProfile.mockReset();
  });

  const renderHero = async (genres: string[]) => {
    const { ForYouTasteHero } = await import('../components/ForYouTasteHero');
    return render(<MemoryRouter><ForYouTasteHero genres={genres} /></MemoryRouter>);
  };

  it('shows the AI headline, genre chips and the loves that have posters', async () => {
    getTasteProfile.mockResolvedValue(profile('Big swashbuckling adventures with a wink.'));
    await renderHero(['Adventure', 'Comedy', 'Action']);

    expect(await screen.findByRole('heading', { name: 'Big swashbuckling adventures with a wink.' })).toBeInTheDocument();
    expect(screen.getByText('Adventure')).toBeInTheDocument();
    expect(screen.getByText('Action')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Tune your taste/ })).toHaveAttribute('href', '/personalization');
    expect(screen.getByRole('link', { name: 'Love 1' })).toHaveAttribute('href', '/movie/1');
    expect(screen.queryByRole('link', { name: 'Love 2' })).not.toBeInTheDocument();
  });

  it('falls back to the genres when there is no AI summary', async () => {
    getTasteProfile.mockResolvedValue(profile(null, []));
    await renderHero(['Adventure', 'Comedy', 'Action']);
    expect(await screen.findByRole('heading', { name: 'You lean Adventure, Comedy and Action.' })).toBeInTheDocument();
  });

  it('still renders when the profile request fails', async () => {
    getTasteProfile.mockRejectedValue(new Error('boom'));
    await renderHero(['Drama']);
    expect(await screen.findByRole('heading', { name: 'You lean Drama.' })).toBeInTheDocument();
  });
});

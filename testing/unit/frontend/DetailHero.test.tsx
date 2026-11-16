import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import type { HeroTrailerSource } from '../../../src/shared/components/detail-hero/useHeroTrailer';

let mockSource: HeroTrailerSource | null = null;
let mockReducedMotion = false;
const useHeroTrailerSpy = vi.fn();

vi.mock('../../../src/shared/components/detail-hero/useHeroTrailer', () => ({
  useHeroTrailer: (...args: unknown[]) => {
    useHeroTrailerSpy(...args);
    return args[2] ? mockSource : null;
  },
}));
vi.mock('../../../src/shared/hooks/useReducedMotion', () => ({
  useReducedMotion: () => mockReducedMotion,
}));

import { DetailHero, HERO_TRAILER_DELAY_MS } from '../../../src/shared/components/detail-hero/DetailHero';

const STREAM: HeroTrailerSource = { youtubeKey: 'abc123', streamUrl: 'https://stream.test/t.mp4', streamHasAudio: false };

const renderHero = (props: Partial<React.ComponentProps<typeof DetailHero>> = {}) =>
  render(
    <DetailHero
      title="Dune: Part Two"
      backdropUrl="https://image.tmdb.org/t/p/original/b.jpg"
      clearLogo="https://image.tmdb.org/t/p/original/logo.png"
      metadata={[<span key="y">2024</span>, <span key="r">2h 46m</span>]}
      overview="Paul Atreides unites with Chani."
      trailer={{ contentType: 'movie', tmdbId: 693134 }}
      {...props}
    />,
  );

const hero = () => screen.getByTestId('detail-hero');
const loadBackdrop = (container: HTMLElement) => {
  const img = container.querySelector('img[alt=""]') as HTMLImageElement;
  fireEvent.load(img);
  // The reveal waits two animation frames so the fade can play (PLX-318).
  act(() => { vi.advanceTimersByTime(40); });
};
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

describe('DetailHero', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockSource = STREAM;
    mockReducedMotion = false;
    useHeroTrailerSpy.mockClear();
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
    HTMLMediaElement.prototype.pause = vi.fn();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the clear logo, metadata and overview over the backdrop', () => {
    renderHero();
    expect(screen.getByRole('heading', { level: 1 })).toContainElement(screen.getByAltText('Dune: Part Two'));
    expect(screen.getByTestId('detail-hero-metadata')).toHaveTextContent('2024');
    expect(screen.getByText('Paul Atreides unites with Chani.')).toBeInTheDocument();
    expect(hero()).toHaveAttribute('data-phase', 'image');
  });

  it('falls back to the title as text when the logo fails to load', () => {
    renderHero();
    fireEvent.error(screen.getByAltText('Dune: Part Two'));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Dune: Part Two');
  });

  it('starts the trailer after the still has held, and shows controls once it plays', () => {
    const { container } = renderHero();
    loadBackdrop(container);
    expect(screen.queryByTestId('detail-hero-trailer')).toBeNull();

    advance(HERO_TRAILER_DELAY_MS);
    expect(hero()).toHaveAttribute('data-phase', 'loading');
    const video = container.querySelector('video') as HTMLVideoElement;
    expect(video).toHaveAttribute('src', STREAM.streamUrl);
    expect(video.muted).toBe(true);

    fireEvent.playing(video);
    expect(hero()).toHaveAttribute('data-phase', 'playing');
    expect(screen.getByLabelText('Pause trailer')).toBeInTheDocument();
    // A video-only stream has nothing to unmute.
    expect(screen.queryByLabelText('Unmute trailer')).toBeNull();

    fireEvent.ended(video);
    expect(screen.getByLabelText('Replay trailer')).toBeInTheDocument();
  });

  it('never looks up or plays a trailer for reduced-motion users', () => {
    mockReducedMotion = true;
    const { container } = renderHero();
    loadBackdrop(container);
    advance(HERO_TRAILER_DELAY_MS * 4);
    expect(hero()).toHaveAttribute('data-phase', 'image');
    expect(useHeroTrailerSpy).toHaveBeenLastCalledWith('movie', 693134, false);
  });

  it('holds the trailer while paused is set', () => {
    const { container, rerender } = renderHero({ paused: true });
    loadBackdrop(container);
    advance(HERO_TRAILER_DELAY_MS * 2);
    expect(hero()).toHaveAttribute('data-phase', 'image');

    rerender(
      <DetailHero
        title="Dune: Part Two"
        backdropUrl="https://image.tmdb.org/t/p/original/b.jpg"
        trailer={{ contentType: 'movie', tmdbId: 693134 }}
        paused={false}
      />,
    );
    advance(HERO_TRAILER_DELAY_MS);
    expect(hero()).toHaveAttribute('data-phase', 'loading');
  });

  it('falls back to the YouTube embed when the direct stream fails', () => {
    const { container } = renderHero();
    loadBackdrop(container);
    advance(HERO_TRAILER_DELAY_MS);
    fireEvent.error(container.querySelector('video') as HTMLVideoElement);
    const iframe = container.querySelector('iframe') as HTMLIFrameElement;
    expect(iframe.src).toContain('youtube-nocookie.com/embed/abc123');
    expect(iframe.src).toContain('mute=1');
  });

  it('shows no trailer layer without a trailer source', () => {
    mockSource = null;
    const { container } = renderHero();
    loadBackdrop(container);
    advance(HERO_TRAILER_DELAY_MS * 2);
    expect(screen.queryByTestId('detail-hero-trailer')).toBeNull();
    expect(hero()).toHaveAttribute('data-phase', 'image');
  });

  it('pins the back button and logo in a sticky header once the page scrolls (PLX-309)', () => {
    const { container } = renderHero({ topActions: <button type="button">Go back</button> });
    loadBackdrop(container);
    expect(screen.getByTestId('detail-hero-sticky')).toHaveAttribute('data-stuck', 'false');
    expect(screen.getAllByRole('button', { name: 'Go back' })).toHaveLength(1);

    const rect = { top: -200, bottom: 600, left: 256, right: 1440, width: 1184, height: 800, x: 256, y: -200, toJSON: () => ({}) };
    vi.spyOn(hero(), 'getBoundingClientRect').mockReturnValue(rect as DOMRect);
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      vi.advanceTimersByTime(50);
    });

    const sticky = screen.getByTestId('detail-hero-sticky');
    expect(sticky).toHaveAttribute('data-stuck', 'true');
    expect(sticky).toHaveStyle({ left: '256px', width: '1184px' });
    expect(sticky.querySelector('img[alt="Dune: Part Two"]')).not.toBeNull();
    // The hero's own top bar hides, so the button exists once to assistive tech.
    expect(screen.getByTestId('detail-hero-top-actions').parentElement?.parentElement).toHaveClass('invisible');
  });
});

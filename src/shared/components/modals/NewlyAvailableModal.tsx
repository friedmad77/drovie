import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { AvailableTitle } from '../../types';
import { getBackdropUrl, getPosterUrl, handlePosterError } from '../../utils/posterUtils';
import { useViewportDetection } from '../../hooks/useViewportDetection';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Button } from '../ui/Button';

interface NewlyAvailableModalProps {
  isOpen: boolean;
  requests: AvailableTitle[];
  onDismiss: () => void;
}

const SWIPE_THRESHOLD_PX = 48;

const detailRouteFor = (title: AvailableTitle): string =>
  title.mediaType === 'tv' ? `/tv/${title.tmdbId}` : `/movie/${title.tmdbId}`;

export const NewlyAvailableModal: React.FC<NewlyAvailableModalProps> = ({
  isOpen,
  requests,
  onDismiss,
}) => {
  const navigate = useNavigate();
  const { isMobile } = useViewportDetection();
  const prefersReducedMotion = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const touchStartXRef = useRef<number | null>(null);

  const total = requests.length;
  const activeTitle = requests[activeIndex];

  useEffect(() => {
    if (!isOpen) return;
    setActiveIndex(0);
  }, [isOpen, requests]);

  useEffect(() => {
    if (!isOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [isOpen]);

  const goNext = useCallback(() => {
    setActiveIndex(idx => (idx + 1) % total);
  }, [total]);

  const goPrev = useCallback(() => {
    setActiveIndex(idx => (idx - 1 + total) % total);
  }, [total]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onDismiss();
      } else if (event.key === 'ArrowRight' && total > 1) {
        goNext();
      } else if (event.key === 'ArrowLeft' && total > 1) {
        goPrev();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onDismiss, goNext, goPrev, total]);

  const handleWatch = useCallback(() => {
    if (!activeTitle) return;
    navigate(detailRouteFor(activeTitle));
    onDismiss();
  }, [activeTitle, navigate, onDismiss]);

  const handleTouchStart = useCallback((event: React.TouchEvent) => {
    touchStartXRef.current = event.touches[0]?.clientX ?? null;
  }, []);

  const handleTouchEnd = useCallback(
    (event: React.TouchEvent) => {
      const startX = touchStartXRef.current;
      touchStartXRef.current = null;
      if (startX === null || total <= 1) return;
      const endX = event.changedTouches[0]?.clientX ?? startX;
      const delta = endX - startX;
      if (Math.abs(delta) < SWIPE_THRESHOLD_PX) return;
      if (delta < 0) {
        goNext();
      } else {
        goPrev();
      }
    },
    [goNext, goPrev, total]
  );

  const backdropUrl = useMemo(
    () => (activeTitle ? getBackdropUrl(activeTitle.backdropPath) : null),
    [activeTitle]
  );
  const posterUrl = useMemo(
    () => (activeTitle ? getPosterUrl(activeTitle.posterPath, 0) : ''),
    [activeTitle]
  );
  const releaseYear = activeTitle?.year ? String(activeTitle.year) : null;

  if (!isOpen || !activeTitle) return null;

  const backdropStyle: React.CSSProperties = backdropUrl
    ? { backgroundImage: `url(${backdropUrl})` }
    : { backgroundColor: '#111' };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Newly available on Plex"
      className="fixed inset-0 z-[100] flex items-center justify-center md:p-6"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <div
        className="absolute inset-0 bg-black/70 md:backdrop-blur-xl"
        onClick={onDismiss}
        aria-hidden="true"
      />

      <div
        className={[
          'relative overflow-hidden bg-plex-black text-white shadow-2xl',
          'w-full h-full',
          'md:h-auto md:w-full md:max-w-3xl md:rounded-2xl md:border md:border-white/10 md:aspect-[16/10]',
          'animate-fadeInUp',
        ].join(' ')}
        onClick={e => e.stopPropagation()}
      >
        <div
          key={activeTitle.id}
          className={[
            'absolute inset-0 bg-center bg-cover',
            prefersReducedMotion ? '' : 'animate-kenburns',
          ].join(' ')}
          style={backdropStyle}
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-black via-black/70 to-black/30"
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/30 to-transparent md:from-black/90 md:via-black/40"
          aria-hidden="true"
        />

        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="absolute top-4 right-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/50 text-white/90 backdrop-blur hover:bg-black/70 hover:text-white transition-colors"
          style={{ top: 'max(1rem, env(safe-area-inset-top))' }}
        >
          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>

        {total > 1 && (
          <div
            className="absolute top-4 left-4 z-10 rounded-full bg-black/50 px-3 py-1 text-xs font-medium text-white/90 backdrop-blur"
            style={{ top: 'max(1rem, env(safe-area-inset-top))' }}
          >
            {activeIndex + 1} of {total}
          </div>
        )}

        {total > 1 && !isMobile && (
          <>
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous"
              className="absolute left-4 top-1/2 z-10 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full bg-black/50 text-white/90 backdrop-blur hover:bg-black/70 hover:text-white transition-colors"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="Next"
              className="absolute right-4 top-1/2 z-10 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full bg-black/50 text-white/90 backdrop-blur hover:bg-black/70 hover:text-white transition-colors"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </>
        )}

        <div
          className={[
            'relative z-[1] flex h-full w-full',
            'flex-col justify-end px-6 pb-10 pt-16',
            'md:flex-row md:items-center md:gap-8 md:px-10 md:py-10',
          ].join(' ')}
          style={{
            paddingBottom: 'max(2.5rem, env(safe-area-inset-bottom))',
          }}
        >
          <div
            key={`poster-${activeTitle.id}`}
            className={[
              'mx-auto md:mx-0 shrink-0 overflow-hidden rounded-xl shadow-[0_24px_60px_rgba(0,0,0,0.7)] ring-1 ring-white/10',
              'w-40 aspect-[2/3] md:w-52',
              prefersReducedMotion ? '' : 'animate-fadeInUp',
            ].join(' ')}
          >
            <img
              src={posterUrl}
              alt={`${activeTitle.title} poster`}
              onError={handlePosterError}
              className="h-full w-full object-cover"
              loading="eager"
            />
          </div>

          <div
            key={`text-${activeTitle.id}`}
            className={[
              'mt-6 md:mt-0 flex-1 text-center md:text-left',
              prefersReducedMotion ? '' : 'animate-fadeInUp [animation-delay:80ms]',
            ].join(' ')}
          >
            <div className="inline-flex items-center gap-2 rounded-full bg-plex-orange/15 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-plex-orange ring-1 ring-plex-orange/30">
              <span className="h-1.5 w-1.5 rounded-full bg-plex-orange animate-pulse" />
              Now available on Plex
            </div>

            <h2 className="mt-4 text-3xl md:text-4xl font-bold leading-tight text-white drop-shadow">
              {activeTitle.title}
            </h2>

            {releaseYear && (
              <p className="mt-1 text-sm text-white/70">{releaseYear}</p>
            )}

            {activeTitle.overview && (
              <p className="mt-4 text-sm md:text-base text-white/80 line-clamp-3 md:line-clamp-4 max-w-prose mx-auto md:mx-0">
                {activeTitle.overview}
              </p>
            )}

            <div className="mt-6 flex flex-col-reverse sm:flex-row gap-3 sm:gap-4 justify-center md:justify-start">
              <Button
                variant="secondary"
                onClick={onDismiss}
                className="min-w-[120px] bg-white/10 text-white border border-white/20 hover:bg-white/20"
              >
                Dismiss
              </Button>
              <Button
                variant="primary"
                onClick={handleWatch}
                className="min-w-[160px] bg-plex-orange hover:bg-plex-orange-hover text-black font-semibold"
              >
                Watch now
              </Button>
            </div>
          </div>
        </div>

        {total > 1 && (
          <div
            className="absolute bottom-3 left-1/2 z-[1] flex -translate-x-1/2 gap-2"
            style={{ bottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
          >
            {requests.map((r, idx) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setActiveIndex(idx)}
                aria-label={`Go to item ${idx + 1}`}
                className={[
                  'h-1.5 rounded-full transition-all',
                  idx === activeIndex ? 'w-6 bg-white' : 'w-1.5 bg-white/40 hover:bg-white/60',
                ].join(' ')}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

NewlyAvailableModal.displayName = 'NewlyAvailableModal';

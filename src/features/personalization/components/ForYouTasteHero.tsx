import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles } from '../../../shared/components/ui/icons';
import { getPosterUrl, handlePosterError } from '../../../shared/utils/posterUtils';
import { getTasteProfile } from '../services/tasteApi';
import type { ProfileTitleReference } from '../types';

/** How many recent loves to fan out on the right. */
const FAN_SIZE = 5;
const POSTER_WIDTH = 104;
const POSTER_STEP = 76;

interface HeroProfile {
  headline: string | null;
  loves: ProfileTitleReference[];
}

/**
 * The profile read is cheap (the structured profile is cached daily and the AI
 * summary is persisted), but it is a second request, so keep the last answer
 * for the session and let the hero render it at once when Home remounts.
 */
let lastProfile: HeroProfile | null = null;

const joinGenres = (genres: string[]): string => {
  if (genres.length <= 1) return genres[0] ?? '';
  if (genres.length === 2) return `${genres[0]} and ${genres[1]}`;
  return `${genres.slice(0, -1).join(', ')} and ${genres[genres.length - 1]}`;
};

const detailPath = (t: ProfileTitleReference) => (t.mediaType === 'movie' ? `/movie/${t.tmdbId}` : `/tv/${t.tmdbId}`);

interface ForYouTasteHeroProps {
  /** Top genre labels from the For You response, strongest first. */
  genres: string[];
}

/**
 * The band above the For You shelves (PLX-337): the AI taste headline, the top
 * genres as chips, and a fan of what you've loved lately. It replaced a
 * one-line "These picks lean …" bar that read as a notice rather than as part
 * of the page.
 *
 * Every part degrades on its own: no Anthropic key means no AI headline, so it
 * says "You lean …" from the genres; no loves with posters means no fan; and
 * if the profile request fails the band still shows the genres.
 */
export const ForYouTasteHero: React.FC<ForYouTasteHeroProps> = ({ genres }) => {
  const [profile, setProfile] = useState<HeroProfile | null>(lastProfile);

  useEffect(() => {
    let cancelled = false;
    getTasteProfile()
      .then((response) => {
        const next: HeroProfile = {
          headline: response.summary?.headline?.trim() || null,
          loves: response.structured.recentLoves.filter((t) => t.posterPath).slice(0, FAN_SIZE),
        };
        lastProfile = next;
        if (!cancelled) setProfile(next);
      })
      .catch(() => {
        if (!cancelled) setProfile((current) => current ?? { headline: null, loves: [] });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const loading = profile === null;
  const headline =
    profile?.headline ??
    (genres.length > 0 ? `You lean ${joinGenres(genres)}.` : 'See what we know about your taste.');
  const loves = profile?.loves ?? [];
  const backdrop = loves[0]?.posterPath ? getPosterUrl(loves[0].posterPath, 1) : null;

  return (
    <div className="w-full pr-4 sm:pr-6 lg:pr-8" data-testid="for-you-taste-hero">
      <section className="relative overflow-hidden rounded-2xl border border-white/[0.06] bg-plex-dark/80">
        {/* A blurred wash of the latest love, so the band takes on its colour. */}
        {backdrop && (
          <img
            src={backdrop}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-25 blur-3xl"
          />
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/80 via-black/55 to-black/10" />

        <div className="relative flex items-center gap-6 px-5 py-5 sm:px-8 sm:py-7">
          <div className="min-w-0 flex-1">
            <Link
              to="/personalization/profile"
              className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-plex-orange hover:text-plex-orange-light"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Your taste, lately
            </Link>

            {loading ? (
              <div className="mt-3 space-y-2" aria-hidden="true">
                <div className="h-6 w-4/5 max-w-lg animate-pulse rounded bg-white/10 sm:h-8" />
              </div>
            ) : (
              <Link to="/personalization/profile" className="group mt-2 block">
                <h2 className="text-xl font-extrabold leading-tight text-white group-hover:underline decoration-2 underline-offset-4 sm:text-3xl">
                  {headline}
                </h2>
              </Link>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              {genres.map((genre) => (
                <span
                  key={genre}
                  className="inline-flex h-7 items-center rounded-full border border-plex-orange/50 bg-plex-orange/15 px-3 text-xs font-semibold text-plex-orange-light sm:h-8 sm:text-sm"
                >
                  {genre}
                </span>
              ))}
              <Link
                to="/personalization"
                className="group ml-1 inline-flex items-center text-sm font-semibold text-plex-orange hover:text-plex-orange-light"
              >
                Tune your taste
                <span className="ml-1 transition-transform group-hover:translate-x-0.5">→</span>
              </Link>
            </div>
          </div>

          {loves.length > 0 && (
            <div
              className="relative hidden h-44 flex-shrink-0 sm:block"
              style={{ width: `${POSTER_WIDTH + (loves.length - 1) * POSTER_STEP}px` }}
              aria-label="Titles you loved recently"
            >
              {loves.map((title, i) => {
                const middle = (loves.length - 1) / 2;
                return (
                  // Rotation on the wrapper, lift on the link: one inline
                  // transform would override the hover class.
                  <div
                    key={`${title.mediaType}-${title.tmdbId}`}
                    className="absolute top-3 w-[104px] hover:!z-10"
                    style={{ left: `${i * POSTER_STEP}px`, transform: `rotate(${(i - middle) * 3}deg)`, zIndex: i }}
                  >
                    <Link
                      to={detailPath(title)}
                      title={title.title}
                      className="block overflow-hidden rounded-lg border border-white/10 shadow-xl shadow-black/60 transition-transform duration-200 hover:-translate-y-1.5"
                    >
                      <img
                        src={getPosterUrl(title.posterPath, 3)}
                        alt={title.title}
                        loading="lazy"
                        onError={handlePosterError}
                        className="aspect-[2/3] w-full object-cover"
                      />
                    </Link>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

ForYouTasteHero.displayName = 'ForYouTasteHero';

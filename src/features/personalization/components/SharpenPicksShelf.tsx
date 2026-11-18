import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShelfHeader } from '../../../shared/components/ui/ShelfHeader';
import { ThumbUp, ThumbUpFilled, ThumbDown, ThumbDownFilled, Check, X } from '../../../shared/components/ui/icons';
import { getPosterUrl, handlePosterError } from '../../../shared/utils/posterUtils';
import { useAuth } from '../../authentication/AuthContext';
import { useExplicitMark } from '../hooks/useExplicitMark';
import { useWiggle } from '../hooks/useWiggle';
import { getRateQueue } from '../services/tasteApi';
import type { ExplicitMark, RateQueueItem } from '../types';
import { MIN_QUEUE_TO_SHOW, endRest, isResting, readSchedule, startRest } from '../utils/rateQueueSchedule';

const QUEUE_SIZE = 12;
/** Let the last thumb visibly land before the cards give way to the banner. */
const CELEBRATE_DELAY_MS = 650;
/** Matches the collapse transition below. */
const COLLAPSE_MS = 450;
/** Skips are remembered per user in this browser; oldest fall off past this. */
const MAX_REMEMBERED_SKIPS = 200;

const keyOf = (item: Pick<RateQueueItem, 'mediaType' | 'tmdbId'>) => `${item.mediaType}:${item.tmdbId}`;
const skipStorageKey = (userId: string | number) => `drovie.rateQueue.skipped.${userId}`;

const readSkips = (userId: string | number): string[] => {
  try {
    const raw = window.localStorage.getItem(skipStorageKey(userId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : [];
  } catch {
    return [];
  }
};

const writeSkips = (userId: string | number, skips: string[]) => {
  try {
    window.localStorage.setItem(skipStorageKey(userId), JSON.stringify(skips.slice(-MAX_REMEMBERED_SKIPS)));
  } catch {
    // Private mode or full storage: the skip just won't outlive the page.
  }
};

type Decision = Exclude<ExplicitMark, 'none'> | 'skipped';

interface RateCardProps {
  item: RateQueueItem;
  skipped: boolean;
  onMark: (key: string, mark: ExplicitMark) => void;
  onSkip: (key: string) => void;
  onUnskip: (key: string) => void;
}

// The card thumbs animate like the poster cards and detail pages do
// (CardThumbs, DetailTasteButtons): a press wiggles the thumb, and picking one
// merges the pair. The other thumb slides under the pick and fades, Skip folds
// away, and the cluster narrows to one slot so the pick sits centred under the
// poster. Hovering the card (or tabbing into it) spreads the pair again so the
// mark can be swapped. Touch screens have no hover to re-spread with, so there
// the pair stays apart, as it does on cards.
//
// Every modifier class is a full literal string for Tailwind's scanner (see
// the note in CardThumbs). The step between slots is a 40px thumb plus 8px.
const FINE = {
  spread: 'w-[88px]',
  collapsed:
    'w-[88px] [@media(hover:hover)_and_(pointer:fine)]:w-10 [@media(hover:hover)_and_(pointer:fine)]:group-hover/rate:w-[88px] [@media(hover:hover)_and_(pointer:fine)]:group-has-[:focus-visible]/rate:w-[88px]',
  secondSlot: 'translate-x-12',
  secondSlotCollapsed:
    'translate-x-12 [@media(hover:hover)_and_(pointer:fine)]:translate-x-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover/rate:translate-x-12 [@media(hover:hover)_and_(pointer:fine)]:group-has-[:focus-visible]/rate:translate-x-12',
  swapTarget:
    '[@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:pointer-events-none [@media(hover:hover)_and_(pointer:fine)]:group-hover/rate:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-hover/rate:pointer-events-auto [@media(hover:hover)_and_(pointer:fine)]:group-has-[:focus-visible]/rate:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-has-[:focus-visible]/rate:pointer-events-auto',
  // Right after a click the pointer is still over the card, so hover would
  // keep the pair spread and the merge would never show. Until the pointer
  // leaves the card it merges regardless of hover; keyboard focus still spreads it.
  collapsedJustPicked:
    'w-[88px] [@media(hover:hover)_and_(pointer:fine)]:w-10 [@media(hover:hover)_and_(pointer:fine)]:group-has-[:focus-visible]/rate:w-[88px]',
  secondSlotJustPicked:
    'translate-x-12 [@media(hover:hover)_and_(pointer:fine)]:translate-x-0 [@media(hover:hover)_and_(pointer:fine)]:group-has-[:focus-visible]/rate:translate-x-12',
  swapTargetJustPicked:
    '[@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:pointer-events-none [@media(hover:hover)_and_(pointer:fine)]:group-has-[:focus-visible]/rate:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-has-[:focus-visible]/rate:pointer-events-auto',
};

type ThumbKind = 'like' | 'dislike';

const RateCard: React.FC<RateCardProps> = ({ item, skipped, onMark, onSkip, onUnskip }) => {
  const key = keyOf(item);
  const { mark, isPending, toggleLike, toggleDislike } = useExplicitMark(item.tmdbId, item.mediaType);
  const { active: wiggling, fire: fireWiggle } = useWiggle<ThumbKind>();
  const [justPicked, setJustPicked] = useState(false);

  useEffect(() => {
    onMark(key, mark);
  }, [key, mark, onMark]);

  const decided = skipped || mark !== 'none';
  const hasMark = mark !== 'none';
  const thumbBase =
    'flex h-10 w-10 items-center justify-center rounded-full border transition-colors disabled:opacity-60';
  const idle = 'border-white/20 bg-black/70 text-white hover:border-plex-orange hover:text-plex-orange';
  const active = 'border-plex-orange bg-plex-orange text-black';

  const thumbs = [
    {
      kind: 'dislike' as const,
      selected: mark === 'disliked',
      Icon: mark === 'disliked' ? ThumbDownFilled : ThumbDown,
      label: `Didn't like ${item.title}`,
      toggle: toggleDislike,
    },
    {
      kind: 'like' as const,
      selected: mark === 'liked',
      Icon: mark === 'liked' ? ThumbUpFilled : ThumbUp,
      label: `Liked ${item.title}`,
      toggle: toggleLike,
    },
  ];

  return (
    <div
      className="group/rate w-36 flex-shrink-0 sm:w-44"
      data-testid="rate-card"
      onMouseLeave={() => setJustPicked(false)}
    >
      <div
        className={`relative overflow-hidden rounded-lg border border-plex-gray bg-plex-dark shadow-lg transition-opacity ${
          decided ? 'opacity-60 hover:opacity-100 has-[:focus-visible]:opacity-100' : ''
        }`}
      >
        <Link to={item.mediaType === 'movie' ? `/movie/${item.tmdbId}` : `/tv/${item.tmdbId}`} className="block">
          <img
            src={getPosterUrl(item.posterPath, 1)}
            alt={item.title}
            loading="lazy"
            onError={handlePosterError}
            className="aspect-[2/3] w-full object-cover"
          />
        </Link>
        <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gray-200">
          {item.mediaType === 'tv' ? 'TV · Watched' : 'Watched'}
        </span>

        <div className="absolute inset-x-0 bottom-0 flex items-center justify-center bg-gradient-to-t from-black/90 via-black/60 to-transparent px-2 pb-3 pt-10">
          {skipped ? (
            <button
              type="button"
              onClick={() => onUnskip(key)}
              className="rounded-full border border-white/20 bg-black/70 px-3 py-2 text-xs font-semibold text-gray-200 hover:border-plex-orange hover:text-plex-orange"
            >
              Skipped · Undo
            </button>
          ) : (
            <>
              <div
                className={`relative h-10 shrink-0 transition-[width] duration-300 ease-out motion-reduce:transition-none ${
                  hasMark ? (justPicked ? FINE.collapsedJustPicked : FINE.collapsed) : FINE.spread
                }`}
                data-testid="rate-thumbs"
              >
                {thumbs.map((t, i) => {
                  const position =
                    i === 0
                      ? 'translate-x-0'
                      : hasMark
                        ? justPicked
                          ? FINE.secondSlotJustPicked
                          : FINE.secondSlotCollapsed
                        : FINE.secondSlot;
                  const swap = hasMark && !t.selected ? (justPicked ? FINE.swapTargetJustPicked : FINE.swapTarget) : '';
                  // The pick sits on top, so the thumb merging into it slides behind.
                  const layer = t.selected ? 'z-10' : 'z-0';
                  return (
                    <button
                      key={t.kind}
                      type="button"
                      aria-label={t.label}
                      aria-pressed={t.selected}
                      disabled={isPending}
                      onClick={() => {
                        fireWiggle(t.kind);
                        setJustPicked(true);
                        void t.toggle();
                      }}
                      className={`${thumbBase} ${t.selected ? active : idle} absolute left-0 top-0 transition-[transform,opacity,color,background-color,border-color] duration-300 ease-out motion-reduce:transition-none ${position} ${swap} ${layer}`}
                    >
                      <span className={`inline-flex ${wiggling === t.kind ? 'motion-safe:animate-thumb-wiggle' : ''}`}>
                        <t.Icon className="h-5 w-5" />
                      </span>
                    </button>
                  );
                })}
              </div>
              {/* Skip folds away once a thumb is picked, so the pick can centre. */}
              <div
                className={`overflow-hidden transition-[max-width,opacity,margin] duration-300 ease-out motion-reduce:transition-none ${
                  hasMark ? 'ml-0 max-w-0 opacity-0' : 'ml-2 max-w-[5rem] opacity-100'
                }`}
                aria-hidden={hasMark || undefined}
              >
                <button
                  type="button"
                  onClick={() => onSkip(key)}
                  tabIndex={hasMark ? -1 : undefined}
                  disabled={hasMark}
                  className="h-10 whitespace-nowrap rounded-full border border-white/20 bg-black/70 px-3 text-xs font-semibold text-gray-300 hover:border-white/40 hover:text-white"
                >
                  Skip
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      <div className="pt-2">
        <h3 className="truncate text-sm font-medium text-white" title={item.title}>
          {item.title}
        </h3>
        {item.year && <p className="text-xs text-gray-400">{item.year}</p>}
      </div>
    </div>
  );
};

RateCard.displayName = 'RateCard';

interface SharpenPicksShelfProps {
  /** Re-ranks the For You shelves once the user has rated something. */
  onRefreshPicks: () => void;
}

/**
 * "Sharpen your picks" (PLX-337): titles you watched on Plex but never rated,
 * one thumb each. Renders nothing until there's something to rate, and the
 * server drops a title from the queue as soon as it has an explicit mark.
 * Skips have no signal kind, so they are kept in this browser and sent back
 * as `skip` so the queue fills with the next title instead.
 *
 * It only appears with at least MIN_QUEUE_TO_SHOW titles to rate.
 *
 * Once every card is rated or skipped the cards give way to an animated
 * thank-you. "Refresh my picks" re-ranks For You and deals the next round of
 * titles into the same shelf; if there are none left, or the user dismisses
 * it (or just leaves), the shelf collapses and rests for a few days
 * (COOLDOWN_MS). If everything was skipped there's nothing to thank, so it
 * just goes and rests. A round left half done comes back on the next visit.
 */
export const SharpenPicksShelf: React.FC<SharpenPicksShelfProps> = ({ onRefreshPicks }) => {
  const { user } = useAuth();
  const userId = user?.id;
  const [items, setItems] = useState<RateQueueItem[] | null>(null);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  // rating → (every card decided) celebrating → leaving → gone. All skips and
  // no ratings skips straight to leaving: there's nothing to celebrate.
  const [phase, setPhase] = useState<'rating' | 'celebrating' | 'loadingMore' | 'leaving' | 'gone'>('rating');
  const [round, setRound] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (userId === undefined || userId === null) return;
    if (isResting(readSchedule(userId), Date.now())) return;
    let cancelled = false;
    getRateQueue(QUEUE_SIZE, readSkips(userId))
      .then((response) => {
        if (cancelled) return;
        setItems(response.items.length >= MIN_QUEUE_TO_SHOW ? response.items : []);
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const handleMark = useCallback((key: string, mark: ExplicitMark) => {
    setDecisions((prev) => {
      if (prev[key] === 'skipped') return prev;
      if (mark === 'none') {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return prev[key] === mark ? prev : { ...prev, [key]: mark };
    });
  }, []);

  const handleSkip = useCallback(
    (key: string) => {
      setDecisions((prev) => ({ ...prev, [key]: 'skipped' }));
      if (userId !== undefined && userId !== null) {
        writeSkips(userId, [...readSkips(userId).filter((k) => k !== key), key]);
      }
    },
    [userId],
  );

  const handleUnskip = useCallback(
    (key: string) => {
      setDecisions((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      if (userId !== undefined && userId !== null) {
        writeSkips(userId, readSkips(userId).filter((k) => k !== key));
      }
    },
    [userId],
  );

  const total = items?.length ?? 0;
  const decided = useMemo(() => Object.keys(decisions).length, [decisions]);
  const rated = useMemo(() => Object.values(decisions).filter((d) => d !== 'skipped').length, [decisions]);
  const allDone = total > 0 && decided >= total;

  useEffect(() => {
    if (phase !== 'rating' || !allDone) return;
    // A finished round rests the shelf straight away, so leaving the page
    // without asking for more counts as not refreshing. Asking for more
    // lifts it again (handleMore).
    if (userId !== undefined && userId !== null) startRest(userId);
    const timer = window.setTimeout(() => setPhase(rated > 0 ? 'celebrating' : 'leaving'), CELEBRATE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [phase, allDone, rated, userId]);

  // "Refresh my picks": re-rank For You, then deal the next round of titles
  // into the shelf. Nothing left to rate means the round really is the last.
  const handleMore = useCallback(() => {
    onRefreshPicks();
    if (userId === undefined || userId === null) {
      setPhase('leaving');
      return;
    }
    const finished = new Set(items?.map(keyOf) ?? []);
    setPhase('loadingMore');
    getRateQueue(QUEUE_SIZE, readSkips(userId))
      .then((response) => {
        // The marks just made can still be landing; never re-deal this round.
        const next = response.items.filter((item) => !finished.has(keyOf(item)));
        if (next.length === 0) {
          setPhase('leaving');
          return;
        }
        endRest(userId);
        setItems(next);
        setDecisions({});
        setRound((r) => r + 1);
        setPhase('rating');
      })
      .catch(() => setPhase('leaving'));
  }, [items, onRefreshPicks, userId]);

  // Collapse from the shelf's real height to nothing, then unmount.
  useEffect(() => {
    if (phase !== 'leaving') return;
    const el = rootRef.current;
    if (el) {
      el.style.maxHeight = `${el.scrollHeight}px`;
      // Next frame, so the browser has the start height to transition from.
      requestAnimationFrame(() => {
        el.style.maxHeight = '0px';
        el.style.opacity = '0';
      });
    }
    const timer = window.setTimeout(() => setPhase('gone'), COLLAPSE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  if (!items || total === 0 || phase === 'gone') return null;

  const progress = (
    <div className="hidden flex-shrink-0 items-center gap-3 pr-6 sm:flex lg:pr-8" aria-live="polite">
      <span className="whitespace-nowrap text-xs text-gray-400 sm:text-sm">
        {decided} of {total} done
      </span>
      <div className="h-1.5 w-24 overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full bg-plex-orange transition-[width] duration-300"
          style={{ width: `${Math.round((decided / total) * 100)}%` }}
        />
      </div>
    </div>
  );

  const likedPosters = items.filter((item) => decisions[keyOf(item)] === 'liked').slice(0, 4);

  return (
    <div
      ref={rootRef}
      className={`shelf-section ${phase === 'leaving' ? 'overflow-hidden transition-[max-height,opacity] duration-[450ms] ease-in-out' : ''}`}
      data-testid="sharpen-picks-shelf"
    >
      <ShelfHeader
        sticky
        title="Sharpen Your Picks"
        subtitle="You watched these on Plex. A thumb on each makes your For You shelves noticeably better."
        icon={ThumbUp}
        trailing={progress}
      />
      {phase === 'celebrating' || phase === 'loadingMore' || (phase === 'leaving' && rated > 0) ? (
        <div className="pr-4 sm:pr-6 lg:pr-8">
          <div
            role="status"
            className="relative flex flex-wrap items-center gap-4 overflow-hidden rounded-2xl border border-plex-orange/40 bg-gradient-to-r from-plex-orange/20 via-plex-orange/10 to-transparent px-5 py-5 motion-safe:animate-celebrate-in sm:px-6"
            data-testid="sharpen-picks-done"
          >
            {/* One light sweep across the banner as it lands. */}
            <div className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-white/15 to-transparent motion-safe:animate-celebrate-sweep motion-reduce:hidden" />
            <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-plex-orange text-black shadow-lg shadow-plex-orange/30 motion-safe:animate-check-pop">
              <Check className="h-6 w-6" />
            </div>
            <div className="min-w-0 flex-1 basis-[calc(100%-3.75rem)] sm:basis-0">
              <p className="text-base font-bold text-white sm:text-lg">
                {rated === 1 ? 'Thanks, 1 rating in.' : `Nice, ${rated} ratings in.`}
              </p>
              <p className="text-sm text-gray-300">Refresh to re-tune your For You picks and get a few more to rate.</p>
            </div>
            {likedPosters.length > 0 && (
              <div className="hidden items-center sm:flex" aria-hidden="true">
                {likedPosters.map((item, i) => (
                  <img
                    key={keyOf(item)}
                    src={getPosterUrl(item.posterPath, 3)}
                    alt=""
                    onError={handlePosterError}
                    className="-ml-3 aspect-[2/3] w-11 rounded-md border border-white/20 object-cover shadow-lg first:ml-0 motion-safe:animate-celebrate-poster"
                    style={{ animationDelay: `${150 + i * 90}ms`, transform: `rotate(${(i - (likedPosters.length - 1) / 2) * 6}deg)` }}
                  />
                ))}
              </div>
            )}
            <div className="ml-[3.75rem] flex items-center gap-2 sm:ml-0">
              <button
                type="button"
                onClick={handleMore}
                disabled={phase !== 'celebrating'}
                className="rounded-md bg-plex-orange px-3 py-1.5 text-sm font-semibold text-black hover:bg-plex-orange/90 disabled:opacity-70"
              >
                {phase === 'loadingMore' ? 'Refreshing…' : 'Refresh my picks'}
              </button>
              <button
                type="button"
                aria-label="Dismiss"
                onClick={() => setPhase('leaving')}
                className="rounded-md p-1.5 text-gray-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          key={round}
          className={`flex gap-3 overflow-x-auto px-1 pb-2 pt-1 scrollbar-hide sm:gap-4 ${round > 0 ? 'motion-safe:animate-celebrate-in' : ''}`}
        >
          {items.map((item) => (
            <RateCard
              key={keyOf(item)}
              item={item}
              skipped={decisions[keyOf(item)] === 'skipped'}
              onMark={handleMark}
              onSkip={handleSkip}
              onUnskip={handleUnskip}
            />
          ))}
        </div>
      )}
    </div>
  );
};

SharpenPicksShelf.displayName = 'SharpenPicksShelf';

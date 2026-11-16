import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTrimmedLogo } from './useTrimmedLogo';
import { Maximize, Pause, Play, RefreshCw, Volume2, VolumeX } from '../ui/icons';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useHeroTrailer } from './useHeroTrailer';

/**
 * Full-width header for the movie, show and season detail pages (desktop
 * layout only; phones keep their square-image hero).
 *
 * The backdrop shows first with the clear logo (or the title) and metadata over
 * it. A few seconds later a muted trailer starts underneath and crossfades in
 * once its first frame is actually playing, then fades back to the image when
 * it ends. The trailer never starts for reduced-motion users, while the hero is
 * scrolled off screen, while the tab is hidden, or while `paused` is set (the
 * page passes that while its own trailer modal or player is open).
 */
export interface DetailHeroProps {
  title: string;
  backdropUrl: string | null;
  clearLogo?: string | null;
  /** Small label above the logo, e.g. "Season 2". A string gets the chip style; a node renders as is. */
  eyebrow?: React.ReactNode;
  /** Short facts joined with dots: year, runtime, genres, rating. */
  metadata?: React.ReactNode[];
  /** Status badges (On Plex, Requested, Returning…) shown after the metadata, scaled to the rating chip. */
  badges?: React.ReactNode;
  overview?: string | null;
  /** Whose trailer to play. Omit for no trailer. */
  trailer?: { contentType: 'movie' | 'tv'; tmdbId: string | number } | null;
  /** Hold the trailer (e.g. while a modal is open). */
  paused?: boolean;
  /** Rendered at the bottom right, opposite the title block. */
  aside?: React.ReactNode;
  /** The page's own details (ratings, status, actions) under the overview. */
  children?: React.ReactNode;
  /** Ref to the details block, e.g. for the page's sticky-banner trigger. */
  detailsRef?: React.Ref<HTMLDivElement>;
  /** Pinned to the hero's top left, e.g. the page's back button (use `HeroButton`). */
  topActions?: React.ReactNode;
}

type Phase = 'image' | 'loading' | 'playing' | 'ended';
type Mode = 'stream' | 'embed';

/** How long the still holds before the trailer is asked for. */
export const HERO_TRAILER_DELAY_MS = 2500;
/** A player that has shown no frame by then is abandoned (or downgraded to the embed). */
const START_TIMEOUT_MS = 12000;
/**
 * The title block comes in in three tiers (logo, then metadata and overview,
 * then ratings, actions and credits), like the iOS Discover hero. Reduced
 * motion gets a plain fade.
 */
const REVEAL = 'motion-safe:animate-hero-reveal motion-reduce:animate-hero-fade';
const REVEAL_TIERS = [REVEAL, `${REVEAL} [animation-delay:110ms]`, `${REVEAL} [animation-delay:220ms]`];
/** The reveal waits for the backdrop to appear, but no longer than this. */
const REVEAL_WAIT_MS = 1200;
/** Matches the player's fade-out (duration-[1200ms]) plus a little. */
const PLAYER_FADE_MS = 1300;
/** A playing stream that makes no progress for this long has ended. */
const STALL_TIMEOUT_MS = 8000;
// Top line fully opaque; the second line fades out at its right end, where MORE sits.
const OVERVIEW_FADE: React.CSSProperties = {
  WebkitMaskImage:
    'linear-gradient(black, black), linear-gradient(to left, transparent 4.5rem, black 7.5rem)',
  WebkitMaskSize: '100% 50%, 100% 50%',
  WebkitMaskPosition: 'top, bottom',
  WebkitMaskRepeat: 'no-repeat',
  maskImage: 'linear-gradient(black, black), linear-gradient(to left, transparent 4.5rem, black 7.5rem)',
  maskSize: '100% 50%, 100% 50%',
  maskPosition: 'top, bottom',
  maskRepeat: 'no-repeat',
};
const YOUTUBE_ORIGINS = ['https://www.youtube-nocookie.com', 'https://www.youtube.com'];

/**
 * The status badges come from shared components sized for cards. Inside the hero
 * they are scaled down to the content-rating chip so the line reads as one row.
 */
const HERO_BADGE_SCALE =
  'inline-flex flex-wrap items-center gap-1.5 empty:hidden ' +
  '[&_*]:!shadow-none [&_*]:!text-[11px] [&_*]:!leading-tight [&_*]:!font-bold ' +
  '[&_.rounded]:!px-1.5 [&_.rounded]:!py-px [&_svg]:!h-2.5 [&_svg]:!w-2.5';

export const DetailHero: React.FC<DetailHeroProps> = ({
  title,
  backdropUrl,
  clearLogo,
  eyebrow,
  metadata = [],
  badges,
  overview,
  trailer,
  paused = false,
  aside,
  children,
  detailsRef,
  topActions,
}) => {
  const reducedMotion = useReducedMotion();
  const source = useHeroTrailer(trailer?.contentType, trailer?.tmdbId, !!trailer && !reducedMotion);

  const rootRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const overviewRef = useRef<HTMLParagraphElement>(null);
  const [overviewExpanded, setOverviewExpanded] = useState(false);
  const [overviewClamped, setOverviewClamped] = useState(false);

  const [imageLoaded, setImageLoaded] = useState(false);
  // The backdrop fades and settles in from a slight zoom. That transition only plays
  // if the hidden state reaches the screen first, and a cached image can report it
  // has loaded before then (React flushes effects before paint after a click), so
  // the image would simply appear. Reveal it two frames later, once the hidden
  // state has been painted (PLX-318).
  const revealFrame = useRef(0);
  const revealImage = useCallback(() => {
    cancelAnimationFrame(revealFrame.current);
    revealFrame.current = requestAnimationFrame(() => {
      revealFrame.current = requestAnimationFrame(() => {
        revealFrame.current = 0;
        setImageLoaded(true);
      });
    });
  }, []);
  useEffect(() => () => cancelAnimationFrame(revealFrame.current), []);
  const [logoFailed, setLogoFailed] = useState(false);
  const [phase, setPhase] = useState<Phase>('image');
  const [mode, setMode] = useState<Mode>('stream');
  const [attempt, setAttempt] = useState(0);
  const [userPaused, setUserPaused] = useState(false);
  // Always starts muted: browsers block unmuted autoplay, and an unmute that
  // isn't a direct response to a click pauses the player instead.
  const [muted, setMuted] = useState(true);
  const [failed, setFailed] = useState(false);
  const [revealWaitOver, setRevealWaitOver] = useState(false);
  const [playerGone, setPlayerGone] = useState(false);
  const [inView, setInView] = useState(true);
  const [pageVisible, setPageVisible] = useState(() => typeof document === 'undefined' || !document.hidden);

  // The title block reveals once the backdrop is in (or after a short wait).
  useEffect(() => {
    setRevealWaitOver(false);
    const timer = window.setTimeout(() => setRevealWaitOver(true), REVEAL_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [title, backdropUrl]);
  const revealReady = imageLoaded || !backdropUrl || revealWaitOver;
  const reveal = (tier: 0 | 1 | 2) => (revealReady ? REVEAL_TIERS[tier] : 'opacity-0');

  // New title: start over.
  useEffect(() => {
    // A cached backdrop can finish loading before this effect runs (switching
    // seasons, for one), and its load event is then already spent. Read the
    // element instead of waiting for an event that won't come.
    const img = imageRef.current;
    cancelAnimationFrame(revealFrame.current);
    setImageLoaded(false);
    if (img && img.complete) revealImage();
    setLogoFailed(false);
    setPhase('image');
    setUserPaused(false);
    setFailed(false);
    setMuted(true);
  }, [backdropUrl, trailer?.contentType, trailer?.tmdbId, revealImage]);

  useEffect(() => {
    setLogoFailed(false);
  }, [clearLogo]);

  // Offer "More" only when two lines actually cut the overview off.
  useEffect(() => {
    setOverviewExpanded(false);
    const el = overviewRef.current;
    if (!el) return;
    const measure = () => setOverviewClamped(el.scrollHeight - el.clientHeight > 2);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [overview]);

  // A new source picks the best mode it offers.
  useEffect(() => {
    setMode(source?.streamUrl ? 'stream' : 'embed');
  }, [source]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting && entry.intersectionRatio > 0.35),
      { threshold: [0, 0.35, 1] },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onVisibility = () => setPageVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const shouldHold = paused || userPaused || !inView || !pageVisible;
  const canStart = !!source && !reducedMotion && (imageLoaded || !backdropUrl) && !shouldHold;

  // The still holds for a beat before the trailer is requested.
  useEffect(() => {
    if (phase !== 'image' || !canStart) return;
    const timer = window.setTimeout(() => setPhase('loading'), HERO_TRAILER_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [phase, canStart]);

  const giveUpOrDowngrade = useCallback(() => {
    if (mode === 'stream' && source?.youtubeKey) {
      setMode('embed');
      setAttempt((n) => n + 1);
    } else {
      // Nothing playable: stay on the still, quietly.
      setFailed(true);
      setPhase('ended');
    }
  }, [mode, source?.youtubeKey]);

  // Back to the backdrop when the trailer ends: leave full screen, fade the
  // player out, then unmount it.
  useEffect(() => {
    if (phase !== 'ended') {
      setPlayerGone(false);
      return;
    }
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => undefined);
    const timer = window.setTimeout(() => setPlayerGone(true), PLAYER_FADE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  // The stream's 'ended' event doesn't always arrive: a proxied stream can stop a
  // fraction short of its duration, or stall on the last bytes. Treat reaching
  // the end, or no progress for a while, as the end.
  useEffect(() => {
    if (mode !== 'stream' || phase !== 'playing') return;
    let lastTime = -1;
    let stuckSince = Date.now();
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || video.paused) {
        stuckSince = Date.now();
        return;
      }
      if (Number.isFinite(video.duration) && video.duration > 0 && video.currentTime >= video.duration - 0.3) {
        setPhase('ended');
        return;
      }
      if (video.currentTime !== lastTime) {
        lastTime = video.currentTime;
        stuckSince = Date.now();
      } else if (Date.now() - stuckSince > STALL_TIMEOUT_MS) {
        setPhase('ended');
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [mode, phase]);

  // A player that never shows a frame is not left spinning forever.
  useEffect(() => {
    if (phase !== 'loading') return;
    const timer = window.setTimeout(giveUpOrDowngrade, START_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [phase, mode, attempt, giveUpOrDowngrade]);

  const postToEmbed = useCallback((func: string) => {
    iframeRef.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args: [] }), '*');
  }, []);

  // YouTube embed state, via the iframe API's postMessage protocol.
  useEffect(() => {
    if (mode !== 'embed' || (phase !== 'loading' && phase !== 'playing')) return;
    const onMessage = (event: MessageEvent) => {
      if (!YOUTUBE_ORIGINS.includes(event.origin)) return;
      if (event.source !== iframeRef.current?.contentWindow) return;
      let data: { event?: string; info?: unknown };
      try {
        data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      } catch {
        return;
      }
      const state =
        data.event === 'onStateChange'
          ? (data.info as number)
          : data.event === 'infoDelivery'
            ? (data.info as { playerState?: number } | null)?.playerState
            : undefined;
      const info = data.event === 'infoDelivery' ? (data.info as { currentTime?: number; duration?: number } | null) : null;
      if (state === 0) setPhase('ended');
      else if (info?.duration && info.currentTime !== undefined && info.currentTime >= info.duration - 0.5) setPhase('ended');
      else if (state === 1) setPhase('playing');
      if (data.event === 'onError') {
        setFailed(true);
        setPhase('ended');
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [mode, phase]);

  // Hold and resume.
  useEffect(() => {
    if (phase !== 'playing' && phase !== 'loading') return;
    if (mode === 'stream') {
      const video = videoRef.current;
      if (!video) return;
      if (shouldHold) video.pause();
      else video.play().catch(() => undefined);
    } else {
      postToEmbed(shouldHold ? 'pauseVideo' : 'playVideo');
    }
  }, [shouldHold, phase, mode, postToEmbed]);

  const hasAudio = mode === 'embed' || !!source?.streamHasAudio;

  useEffect(() => {
    if (mode === 'stream' && videoRef.current) videoRef.current.muted = muted || !hasAudio;
    else if (mode === 'embed' && phase === 'playing') postToEmbed(muted ? 'mute' : 'unMute');
  }, [muted, mode, phase, hasAudio, postToEmbed]);

  const toggleMuted = () => setMuted((prev) => !prev);


  // Fullscreen plays the trailer itself (with sound and the player's own controls),
  // not the hero around it.
  const [isFullscreen, setIsFullscreen] = useState(false);
  const canFullscreen =
    typeof document !== 'undefined' &&
    (document.fullscreenEnabled ||
      (mode === 'stream' &&
        typeof (videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null)?.webkitEnterFullscreen ===
          'function'));
  const enterFullscreen = () => {
    const target: (HTMLElement & { webkitEnterFullscreen?: () => void }) | null =
      mode === 'stream' ? videoRef.current : iframeRef.current;
    if (!target) return;
    setUserPaused(false);
    if (hasAudio) setMuted(false);
    if (target.requestFullscreen) {
      target.requestFullscreen().catch(() => {});
    } else {
      target.webkitEnterFullscreen?.(); // iOS Safari, <video> only
    }
  };
  useEffect(() => {
    const onChange = () => {
      const el = document.fullscreenElement;
      const active = !!el && (el === videoRef.current || el === iframeRef.current);
      setIsFullscreen(active);
      if (videoRef.current) videoRef.current.controls = active;
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const replay = () => {
    setUserPaused(false);
    setMode(source?.streamUrl ? 'stream' : 'embed');
    setAttempt((n) => n + 1);
    setPhase('loading');
  };

  // On 'ended' the player stays mounted just long enough to fade out over the
  // backdrop, then goes away.
  const playerMounted = phase === 'loading' || phase === 'playing' || (phase === 'ended' && !playerGone);

  // Stop a stream player for good when it goes away (title change, fallback to
  // YouTube, leaving the page). Browsers are meant to pause a removed <video>,
  // but dropping the source as well guarantees nothing keeps playing or buffering.
  useEffect(() => {
    if (!playerMounted || mode !== 'stream') return;
    const video = videoRef.current;
    return () => {
      if (!video) return;
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [playerMounted, mode, attempt]);
  const trailerVisible = phase === 'playing';
  // The logo waits for its trimmed copy (a moment at most) so it doesn't jump in size.
  const trimmedLogo = useTrimmedLogo(clearLogo && !logoFailed ? clearLogo : null);
  const showLogo = !!clearLogo && !logoFailed;

  // Pause, sound and full screen while the trailer plays (shared by the hero's
  // top bar and the sticky header).
  const playingControls = (
        <>
          <HeroButton
            label={userPaused ? 'Play trailer' : 'Pause trailer'}
            onClick={() => setUserPaused((p) => !p)}
          >
            {userPaused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
          </HeroButton>
          {hasAudio && (
            <HeroButton label={muted ? 'Unmute trailer' : 'Mute trailer'} onClick={toggleMuted}>
              {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
            </HeroButton>
          )}
          {canFullscreen && !isFullscreen && (
            <HeroButton label="Watch trailer full screen" onClick={enterFullscreen}>
              <Maximize className="h-5 w-5" />
            </HeroButton>
          )}
        </>
  );

  // Sticky header (PLX-309): as soon as the page scrolls, a bar pinned under the
  // app header takes over the hero's top bar. The back button and trailer
  // controls sit at exactly the same spot, so they read as staying put while
  // the hero scrolls away; the logo moves to the bar's centre. The controls
  // fade out once the trailer stops playing (it ends, or holds off screen).
  const [stuck, setStuck] = useState(false);
  const [barBox, setBarBox] = useState<{ left: number; width: number } | null>(null);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const rect = el.getBoundingClientRect();
      setStuck(rect.top < -1);
      setBarBox((prev) =>
        prev && prev.left === rect.left && prev.width === rect.width ? prev : { left: rect.left, width: rect.width },
      );
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    resizeObserver?.observe(el);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      resizeObserver?.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  const stickyControlsVisible = phase === 'playing' && inView && pageVisible && !!source && !failed;

  const embedSrc = source
    ? `https://www.youtube-nocookie.com/embed/${source.youtubeKey}?autoplay=1&mute=1&controls=0&disablekb=1&fs=0&iv_load_policy=3&modestbranding=1&playsinline=1&rel=0&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`
    : '';

  return (
    <section
      ref={rootRef}
      aria-label={`${title} header`}
      data-testid="detail-hero"
      data-phase={phase}
      // A floor rather than a fixed height: the page's details sit inside the hero
      // and it grows to hold them.
      className="group relative flex w-full flex-col justify-end overflow-hidden min-h-[calc(var(--app-header-offset,0px)+clamp(460px,min(80vh,62vw),880px))]"
    >
      {/* Media and scrims, faded into the page background at the bottom */}
      {/* Starts below the fixed app header so the top of the trailer and backdrop
          isn't hidden behind it. */}
      <div className="absolute inset-x-0 bottom-0 top-[var(--app-header-offset,0px)] [mask-image:linear-gradient(to_bottom,black_75%,transparent)]">
      <div className="absolute inset-0 bg-black [container-type:size]">
        {backdropUrl && (
          <img
            key={backdropUrl}
            ref={imageRef}
            src={backdropUrl}
            alt=""
            onLoad={revealImage}
            onError={revealImage}
            className={`absolute inset-0 h-full w-full object-cover object-[center_25%] transition-[opacity,transform] ease-out ${
              reducedMotion ? 'duration-300' : 'duration-[1400ms]'
            } ${imageLoaded ? 'opacity-100 scale-100' : `opacity-0 ${reducedMotion ? '' : 'scale-[1.04]'}`}`}
          />
        )}

        {playerMounted && source && (
          <div
            key={`${mode}-${attempt}`}
            data-testid="detail-hero-trailer"
            className={`absolute inset-0 transition-opacity duration-[1200ms] ease-in-out ${
              trailerVisible ? 'opacity-100' : 'opacity-0'
            }`}
            aria-hidden="true"
          >
            {mode === 'stream' && source.streamUrl ? (
              <video
                ref={videoRef}
                src={source.streamUrl}
                className="absolute inset-0 h-full w-full object-cover"
                autoPlay
                muted
                playsInline
                preload="auto"
                disablePictureInPicture
                onPlaying={() => setPhase('playing')}
                onEnded={() => setPhase('ended')}
                onError={giveUpOrDowngrade}
              />
            ) : (
              <iframe
                ref={iframeRef}
                src={embedSrc}
                title=""
                tabIndex={-1}
                allow="autoplay; encrypted-media; fullscreen"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
                onLoad={() => {
                  // Subscribe to state changes; YouTube only reports to a page that asks.
                  iframeRef.current?.contentWindow?.postMessage(
                    JSON.stringify({ event: 'listening', id: 'detail-hero' }),
                    '*',
                  );
                }}
                // Cover the hero like object-cover would, then crop a little more so
                // YouTube's title bar and logo sit outside the frame.
                className="pointer-events-none absolute left-1/2 top-1/2 [&:fullscreen]:pointer-events-auto [&:fullscreen]:!h-full [&:fullscreen]:!w-full [&:fullscreen]:!translate-x-0 [&:fullscreen]:!translate-y-0 [&:fullscreen]:!scale-100 h-[max(56.25cqw,100cqh)] w-[max(100cqw,177.78cqh)] -translate-x-1/2 -translate-y-1/2 scale-[1.2] border-0"
              />
            )}
          </div>
        )}
      </div>

      {/* Scrims, kept light so the trailer reads (PLX-312): one behind the text on the
          left and one along the bottom. The top buttons carry their own backdrop, and
          the text has drop shadows, so there is no top scrim. */}
      <div className="pointer-events-none absolute inset-y-0 left-0 w-full max-w-[56rem] bg-gradient-to-r from-black/60 via-black/20 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/50 to-transparent" />
      </div>

      {/* Top bar: the page's back button on the left, trailer controls on the right.
          The hero runs up under the fixed app header, so it clears it. */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-[calc(var(--app-header-offset,0px)+1rem)] z-30 ${stuck ? 'invisible' : ''}`}
        aria-hidden={stuck || undefined}
      >
        <div className="mx-auto flex max-w-[1680px] items-center justify-between gap-4 px-6 xl:px-8">
          <div className="pointer-events-auto flex items-center gap-2" data-testid="detail-hero-top-actions">
            {topActions}
          </div>
          <div className="pointer-events-auto">
            {(phase === 'playing' || phase === 'ended') && source && !failed && (
              <div className="flex items-center gap-2" data-testid="detail-hero-controls">
                {phase === 'ended' ? (
                  <HeroButton label="Replay trailer" onClick={replay}>
                    <RefreshCw className="h-5 w-5" />
                  </HeroButton>
                ) : (
                  playingControls
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Title block */}
      <div className="relative pt-40">
        <div className="mx-auto flex max-w-[1680px] items-end justify-between gap-8 px-6 pb-20 xl:px-8 xl:pb-24">
          <div className="min-w-0 max-w-3xl flex-1">
          {/* Keyed on the title so the reveal plays again for a new title */}
          <div key={`head-${title}`}>
            {eyebrow && (
              <div className={`mb-3 ${reveal(0)}`}>
                {typeof eyebrow === 'string' ? (
                  <span className="inline-flex items-center rounded-md border border-white/25 bg-black/30 px-2.5 py-1 text-xs font-semibold uppercase tracking-wider text-white/90 backdrop-blur-sm">
                    {eyebrow}
                  </span>
                ) : (
                  eyebrow
                )}
              </div>
            )}

            {showLogo ? (
              <h1 className="mb-3 min-h-[3rem]">
                <img
                  src={trimmedLogo ?? undefined}
                  hidden={!trimmedLogo}
                  alt={title}
                  onError={() => setLogoFailed(true)}
                  className={`block h-auto max-h-20 w-auto max-w-[min(100%,20rem)] object-contain object-left drop-shadow-[0_4px_24px_rgba(0,0,0,0.6)] xl:max-h-24 xl:max-w-[min(100%,24rem)] ${reveal(0)}`}
                />
              </h1>
            ) : (
              <h1 className={`mb-3 max-w-[30rem] ${reveal(0)} text-3xl font-bold leading-tight tracking-tight text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.7)] xl:text-4xl`}>
                {title}
              </h1>
            )}

            {(metadata.length > 0 || badges) && (
              <div
                data-testid="detail-hero-metadata"
                className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-white/85 drop-shadow ${reveal(1)}`}
              >
                {metadata.map((item, i) => (
                  <React.Fragment key={i}>
                    {i > 0 && <span aria-hidden="true" className="text-white/50">·</span>}
                    {item}
                  </React.Fragment>
                ))}
                {badges && (
                  <span data-testid="detail-hero-badges" className={HERO_BADGE_SCALE}>
                    {badges}
                  </span>
                )}
              </div>
            )}

            {overview && (
              <div className={`relative mt-3 max-w-[30rem] ${reveal(1)}`}>
                <p
                  ref={overviewRef}
                  className={`text-[15px] leading-relaxed text-white/85 drop-shadow ${
                    overviewExpanded ? 'max-h-48 overflow-y-auto pr-2' : 'line-clamp-2'
                  }`}
                  // Clamped: fade the end of the second line under the MORE pill.
                  style={overviewClamped && !overviewExpanded ? OVERVIEW_FADE : undefined}
                >
                  {overview}
                </p>
                {(overviewClamped || overviewExpanded) && (
                  <button
                    type="button"
                    onClick={() => setOverviewExpanded((v) => !v)}
                    aria-expanded={overviewExpanded}
                    className={`rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wider text-white backdrop-blur-sm transition-colors hover:bg-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-plex-orange ${
                      overviewExpanded ? 'mt-2' : 'absolute bottom-0.5 right-0'
                    }`}
                  >
                    {overviewExpanded ? 'Less' : 'More'}
                  </button>
                )}
              </div>
            )}
          </div>

            {children && (
              <div key={`details-${title}`} ref={detailsRef} data-testid="detail-hero-details" className={`mt-5 ${reveal(2)}`}>
                {children}
              </div>
            )}
          </div>

          {/* Right column: the credits (aside), bottom-aligned with the actions */}
          <div className="flex flex-shrink-0 flex-col items-end gap-5 text-right">
            {aside && (
              <div key={`aside-${title}`} className={reveal(2)}>
                {aside}
              </div>
            )}
          </div>
        </div>
      </div>

      {barBox &&
        createPortal(
          <div
            className="pointer-events-none fixed top-[var(--app-header-offset,0px)] z-[100]"
            style={{ left: barBox.left, width: barBox.width }}
            data-testid="detail-hero-sticky"
            data-stuck={stuck}
          >
            {/* No bar of its own: the buttons float as they do on the hero, and the logo
                gets a soft scrim. Mounted only while stuck, so the page never holds two
                copies of these. */}
            {stuck && (
            <div className="relative mx-auto grid max-w-[1680px] grid-cols-[1fr_auto_1fr] items-center gap-4 px-6 py-4 xl:px-8">
              <div className="pointer-events-auto flex items-center gap-2">{topActions}</div>
              <div className="relative flex h-10 items-center justify-center motion-safe:animate-hero-fade">
                <div
                  aria-hidden
                  className="pointer-events-none absolute -inset-x-16 -inset-y-8 -z-10 bg-[radial-gradient(closest-side,rgba(0,0,0,0.65),rgba(0,0,0,0.35)_55%,transparent)]"
                />
                {showLogo ? (
                  <img src={trimmedLogo || clearLogo || undefined} alt={title} className="max-h-10 max-w-[220px] object-contain" />
                ) : (
                  <span className="truncate text-lg font-semibold text-white">{title}</span>
                )}
              </div>
              <div
                className={`flex items-center justify-end gap-2 transition-opacity duration-500 ${
                  stickyControlsVisible ? 'pointer-events-auto opacity-100' : 'opacity-0'
                }`}
                data-testid="detail-hero-sticky-controls"
                aria-hidden={!stickyControlsVisible || undefined}
              >
                {(phase === 'playing' || phase === 'ended') && source && !failed && playingControls}
              </div>
            </div>
            )}
          </div>,
          document.body,
        )}
    </section>
  );
};
DetailHero.displayName = 'DetailHero';

export const HeroButton: React.FC<{ label: string; onClick: () => void; children: React.ReactNode }> = ({
  label,
  onClick,
  children,
}) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={label}
    title={label}
    className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/40 text-white backdrop-blur-md transition-colors duration-200 hover:border-plex-orange/60 hover:text-plex-orange focus:outline-none focus-visible:ring-2 focus-visible:ring-plex-orange"
  >
    {children}
  </button>
);

/**
 * Popular People service
 *
 * Single source of truth for the Discover "Popular People" shelf. Both the
 * REST route (features/movies/routes/search.ts) and the GraphQL resolver
 * (shared/graphql/resolvers/person.ts) go through here so the quality
 * filtering, paging, and caching stay consistent across clients.
 *
 * TMDB's /person/popular is noisy: it surfaces people with no profile image,
 * no recognizable work, adult-film performers, and — the bulk of the list —
 * performers known only for foreign-language titles this app doesn't carry.
 * We filter those out and page through additional results (in parallel) to
 * backfill the count that filtering removes.
 *
 * Note what the quality gate can and cannot see. TMDB ranks /person/popular by
 * a popularity score driven by search traffic, not career significance, so the
 * list over-represents performers with large obscure filmographies and one
 * incidental credit in something famous. `known_for` (3 entries, no billing
 * information) is all we get without a per-person extra request, which is why
 * the gate keys off how MANY credits clear the notability bar rather than the
 * person's role in any of them — see POPULAR_PEOPLE_MIN_NOTABLE_CREDITS.
 */

import axios from 'axios';

import { POPULAR_PEOPLE_CACHE_KEY } from '../../../shared/cache/cacheKeys';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import configHelper, {
  DEFAULT_MIN_FOREIGN_TV_VOTE_COUNT,
  DEFAULT_MIN_FOREIGN_VOTE_COUNT,
} from '../../../shared/utils/configHelper';
import {
  getNotabilityThreshold,
  passesLanguageNotability,
} from '../../../shared/utils/notabilityFilter';
import { createSingleFlight } from '../../../shared/utils/singleFlight';
import { createServiceLogger } from '../../../utils/logger';
import movieCacheService from './movieCacheService';

const logger = createServiceLogger('PopularPeople');

// Reuse the shared cache-service singleton rather than constructing another.
const apiCacheService = movieCacheService.apiCacheService;

// TMDB caps /person/popular pagination at 500 pages.
const TMDB_MAX_PAGE = 500;

// Target number of quality people to present, and the size of the TMDB page
// window each logical page maps to. Filtering thins each page, so several pages
// of candidates are needed to yield the target. Windows are non-overlapping
// (logical page P → TMDB pages [(P-1)*K+1 .. P*K]) so paginating clients never
// see the same person twice across consecutive pages.
//
// K was raised from 3 to 5 when the notability gate landed: it removes a large
// share of each raw TMDB page (most of /person/popular is performers known only
// for foreign-language titles), and 3 pages of candidates no longer reliably
// filled 20 slots. An under-filled shelf reads as broken, so the window buys
// headroom.
//
// All K pages are fetched, in parallel, on every uncached load — TARGET equals
// TMDB's 20-per-page size, so no single page can ever clear the target once any
// filtering happens. They share the process-wide TMDB semaphore (8 slots), so
// raising K further trades shelf completeness against TMDB pressure.
const POPULAR_PEOPLE_TARGET = 20;
const POPULAR_PEOPLE_FETCH_PAGES = 5;

/** A person entry as returned by TMDB's /person/popular endpoint. */
export interface PopularPersonTMDB {
  id: number;
  name: string;
  adult?: boolean;
  profile_path: string | null;
  known_for_department?: string;
  popularity?: number;
  gender?: number;
  known_for?: Array<{
    id: number;
    title?: string;
    name?: string;
    media_type?: 'movie' | 'tv';
    poster_path?: string | null;
    // Both present on /person/popular known_for entries (movie and tv alike);
    // they're what the notability gate reads.
    original_language?: string;
    vote_count?: number;
  }>;
}

/**
 * Per-media-kind foreign-language vote_count floors, resolved once per fetch.
 * Movies and TV need separate thresholds because TV vote counts run far lower
 * — see shared/utils/notabilityFilter.
 */
export interface NotabilityThresholds {
  movie: number;
  tv: number;
}

/** Canonical, quality-filtered popular-person shape (also the cached shape). */
export interface PopularPerson {
  id: number;
  name: string;
  profile_path: string | null;
  known_for_department: string;
  popularity?: number;
  gender?: number;
  known_for: Array<{
    id: number;
    title?: string;
    name?: string;
    media_type: string;
    poster_path?: string | null;
  }>;
}

/**
 * How many of a person's `known_for` credits must clear the notability gate.
 *
 * TMDB returns at most 3 known_for entries, so 2 is a real bar without being
 * unreachable. It was raised from 1 after Yvonne Yung Hung (122822) reached the
 * shelf: a Hong Kong Category III performer whose ONLY qualifying credit was
 * *The Legend of Drunken Master* (cn, 1114 votes — 11% over the 1000 floor), in
 * which she is billed 11th of 49 as "Ling's Friend at ABC Cafe". Her other two
 * credits had 73 and 23 votes.
 *
 * The failure it fixes: a one-credit rule measures the notability of the
 * TITLE, not of the PERSON, so an incidental bit part in one famous film
 * qualified someone whose actual filmography the library would never carry.
 * Requiring two makes the signal "this person recurs in notable work" rather
 * than "this person was once in something notable".
 *
 * Cheaper signals were measured against live TMDB and rejected: TMDB's `adult`
 * flag is false for her AND for both Category III films; billing order doesn't
 * separate her (order 11) from legitimate character actors (Kim Sun-young is
 * also order 11 in *The Chaser*); and person `popularity` is inverted for this
 * class — hers (26.4) outranks Kim Sun-young's (18.1) because TMDB popularity
 * tracks search traffic.
 *
 * Measured cost across TMDB pages 1-15: the candidate pool drops from ~78-83 to
 * ~73-79 per 5-page window against a target of 20, so the shelf still fills.
 * Known collateral: performers with exactly one qualifying credit are dropped
 * even when legitimate (Shu Qi, kept only by an English credit in
 * *The Transporter*; Kim Sun-young). Accepted deliberately — the alternative
 * rules tested could not separate those from the Category III cases.
 */
export const POPULAR_PEOPLE_MIN_NOTABLE_CREDITS = 2;

/**
 * True when the person has at least POPULAR_PEOPLE_MIN_NOTABLE_CREDITS credits
 * this app's audience would plausibly recognize: named works that clear the
 * app-wide notability gate.
 *
 * This is the fix for the shelf being dominated by performers known only for
 * foreign-language titles the library doesn't carry. It deliberately reuses
 * `passesLanguageNotability` — the single foreign-language gate for the whole
 * app — rather than hardcoding `original_language === 'en'`, so the admin's
 * existing `min_foreign_vote_count` / `min_foreign_tv_vote_count` settings
 * govern this shelf exactly as they govern the movie and TV shelves. A
 * performer known for widely-rated foreign titles (Parasite, Squid Game)
 * still qualifies, because those titles themselves pass the app's gate.
 *
 * Each credit is judged against the threshold for its own media_type; the field
 * is lowercased and entries with no `media_type` are treated as movies, both
 * matching `mapPopularPerson`. The lowercasing is not cosmetic: the declared
 * union type hides any casing drift from the compiler, and a `'TV'` judged
 * against the movie floor would silently drop recognizable TV performers.
 *
 * We intentionally do NOT require a poster on the credit — TMDB frequently
 * omits posters for older titles, and rejecting on it would drop recognizable
 * people. Credits with no `original_language` pass, per the gate's fail-open
 * rule for unclassifiable items.
 */
export function hasNotableWork(
  person: PopularPersonTMDB,
  thresholds: NotabilityThresholds
): boolean {
  const works = person.known_for || [];
  let notable = 0;
  for (const work of works) {
    // Require a recognizable credit (a titled/named work).
    if (!work.title && !work.name) continue;
    const kind = work.media_type?.toLowerCase();
    const threshold = kind === 'tv' ? thresholds.tv : thresholds.movie;
    if (!passesLanguageNotability(work, threshold)) continue;
    notable++;
    if (notable >= POPULAR_PEOPLE_MIN_NOTABLE_CREDITS) return true;
  }
  return false;
}

/**
 * Decide whether a popular-person entry is high enough quality to show.
 *
 * Keep only entries a user would plausibly recognize: has a profile photo, is
 * not flagged adult, and has at least POPULAR_PEOPLE_MIN_NOTABLE_CREDITS
 * notable credits (see `hasNotableWork`).
 *
 * `thresholds` is required rather than defaulted: a default of 0 would silently
 * disable the language gate for any caller that forgot to pass it, which is the
 * exact regression this filter exists to prevent.
 */
export function isQualityPopularPerson(
  person: PopularPersonTMDB,
  thresholds: NotabilityThresholds
): boolean {
  // No profile image reads as low quality and leaves an empty placeholder.
  if (!person.profile_path) return false;

  // Exclude adult-film performers.
  if (person.adult) return false;

  if (!hasNotableWork(person, thresholds)) return false;

  return true;
}

/** Map a raw TMDB popular-person entry to the canonical shape. */
function mapPopularPerson(person: PopularPersonTMDB): PopularPerson {
  return {
    id: person.id,
    name: person.name,
    profile_path: person.profile_path,
    known_for_department: person.known_for_department || 'Acting',
    popularity: person.popularity,
    gender: person.gender,
    known_for: (person.known_for || []).slice(0, 3).map((work) => ({
      id: work.id,
      title: work.title,
      name: work.name,
      media_type: work.media_type?.toLowerCase() || 'movie',
      poster_path: work.poster_path,
    })),
  };
}

/**
 * configHelper's own fallbacks for `min_foreign_vote_count` /
 * `min_foreign_tv_vote_count`, imported rather than restated so there is one
 * definition of the built-in floors.
 */
const FALLBACK_THRESHOLDS: NotabilityThresholds = {
  movie: DEFAULT_MIN_FOREIGN_VOTE_COUNT,
  tv: DEFAULT_MIN_FOREIGN_TV_VOTE_COUNT,
};

/**
 * Read both foreign-language vote_count floors once per fetch.
 *
 * Note what a settings outage actually does here: `configHelper.getCachedSetting`
 * swallows DB errors and returns a stale-or-null value, so the getters resolve
 * to their built-in defaults and the gate stays at 1000/200. It does **not**
 * open. The catch below therefore only covers an unexpected throw, and it
 * deliberately keeps the gate at those same defaults rather than falling back to
 * zeros — zeros would admit every language, i.e. re-introduce exactly the
 * flooded shelf this filter exists to prevent. Nothing here can blank the shelf,
 * so there is no reason to prefer the permissive direction.
 */
async function resolveNotabilityThresholds(): Promise<NotabilityThresholds> {
  try {
    const [movie, tv] = await Promise.all([
      getNotabilityThreshold('movie'),
      getNotabilityThreshold('tv'),
    ]);
    return { movie, tv };
  } catch (error) {
    logger.error(
      `Failed to resolve notability thresholds, falling back to defaults ` +
        `(movie ${FALLBACK_THRESHOLDS.movie}, tv ${FALLBACK_THRESHOLDS.tv}):`,
      error
    );
    return { ...FALLBACK_THRESHOLDS };
  }
}

/**
 * Collapses concurrent cold fetches of the SAME logical page onto one TMDB
 * window. Only page 1 is cached, so a burst arriving on an empty or expired
 * cache (deploy, TTL rollover, an admin threshold change invalidating the
 * shelf) would otherwise have every request fan out its own
 * POPULAR_PEOPLE_FETCH_PAGES requests into the shared 8-slot TMDB semaphore.
 * Module-scoped so it spans requests; see shared/utils/singleFlight.
 */
const popularPeopleInFlight = createSingleFlight<PopularPerson[]>();

/**
 * Fetch quality-filtered popular people. Page 1 is cached; other pages are
 * fetched fresh. Returns up to POPULAR_PEOPLE_TARGET canonical entries.
 */
export async function getQualityPopularPeople(
  options: { page?: number; forceRefresh?: boolean } = {}
): Promise<PopularPerson[]> {
  const { page = 1, forceRefresh = false } = options;

  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    throw new Error('TMDB API key not configured');
  }

  const safePage = Math.min(Math.max(page, 1), 50);

  // Check cache for page 1. The cache stores the canonical shape (knownFor
  // included), so every consumer gets identical data regardless of source.
  if (!forceRefresh && safePage === 1) {
    const cached = await apiCacheService.getCachedResponse(POPULAR_PEOPLE_CACHE_KEY);
    if (cached && Array.isArray(cached)) {
      logger.info(`Serving ${cached.length} cached popular people`);
      return cached as PopularPerson[];
    }
  }

  // A forceRefresh caller must NOT join an in-flight window: that window may
  // have resolved its notability thresholds seconds earlier, before whatever
  // change prompted the refresh, so joining it would hand the admin pre-change
  // results. Refresh is auth-gated and rare, so it simply runs its own fetch.
  //
  // This closes the JOIN path only, not the write race. An older non-refresh
  // window still holds pre-change thresholds and still writes unconditionally
  // when it settles, so it can land after the refresh and re-pin stale data for
  // the full TTL. Self-healing (refresh again) and bounded by one fetch
  // duration, but real — closing it needs a generation counter bumped by
  // `invalidateForeignFilteredCaches`, captured before the fetch and re-checked
  // at the cache write.
  if (forceRefresh) return fetchPopularPeoplePage(safePage, TMDB_API_KEY);

  // Past the cache check, so a warm hit never queues behind an in-flight fetch.
  return popularPeopleInFlight(String(safePage), () =>
    fetchPopularPeoplePage(safePage, TMDB_API_KEY)
  );
}

/**
 * The uncached path: resolve thresholds, fetch the page's TMDB window, filter,
 * and (for page 1, from a clean window) cache. Split out of
 * `getQualityPopularPeople` so the whole of it runs inside one single-flight
 * entry — including the cache WRITE, so the shared result is stored exactly
 * once rather than by every waiter.
 */
async function fetchPopularPeoplePage(
  safePage: number,
  TMDB_API_KEY: string
): Promise<PopularPerson[]> {
  const thresholds = await resolveNotabilityThresholds();

  const collected: PopularPerson[] = [];
  const seenIds = new Set<number>();
  let examined = 0;
  let notabilityDrops = 0;
  let noCreditDrops = 0;
  let unusableDrops = 0;

  // Accumulate quality-filtered, deduplicated people from a page of results.
  // Returns true once the target count is reached.
  const collectFrom = (results: PopularPersonTMDB[]): boolean => {
    for (const person of results) {
      // Mark before judging, not after: TMDB's window pages overlap, and only
      // marking people who PASS meant a rejected person appearing on two pages
      // was counted twice in the drop tallies below — inflating the very
      // numbers an operator reads to size "how much would lowering the
      // threshold recover".
      if (seenIds.has(person.id)) continue;
      seenIds.add(person.id);
      examined++;
      if (!isQualityPopularPerson(person, thresholds)) {
        // Attribute the drop so an over-tight threshold is visible in the logs
        // rather than showing up only as a short shelf. The buckets are counted
        // separately on purpose: only `notabilityDrops` responds to lowering
        // min_foreign_vote_count, so lumping in people TMDB simply gave no named
        // credit — or no photo at all — would overstate what the remedy can
        // recover. Together they account for every examined candidate, so the
        // logged tally reconciles: examined = kept + the three drop buckets.
        if (!person.profile_path || person.adult) {
          unusableDrops++;
        } else {
          const hasNamedCredit = (person.known_for || []).some((w) => Boolean(w.title || w.name));
          if (hasNamedCredit) notabilityDrops++;
          else noCreditDrops++;
        }
        continue;
      }
      collected.push(mapPopularPerson(person));
      if (collected.length >= POPULAR_PEOPLE_TARGET) return true;
    }
    return collected.length >= POPULAR_PEOPLE_TARGET;
  };

  const fetchPage = async (p: number): Promise<PopularPersonTMDB[]> => {
    const response = await tmdbGet(`/person/popular`, {
      params: { api_key: TMDB_API_KEY, language: 'en-US', page: p },
      timeout: 10000,
    });
    return response.data?.results || [];
  };

  // Map this logical page to its own non-overlapping window of TMDB pages.
  const startPage = (safePage - 1) * POPULAR_PEOPLE_FETCH_PAGES + 1;
  const windowPages: number[] = [];
  for (let i = 0; i < POPULAR_PEOPLE_FETCH_PAGES && startPage + i <= TMDB_MAX_PAGE; i++) {
    windowPages.push(startPage + i);
  }

  // Fetch the whole window in one parallel round.
  //
  // This used to probe page 1 first and only backfill "if filtering thinned it
  // below target". That was never a real saving: POPULAR_PEOPLE_TARGET (20)
  // equals TMDB's page size (20), so a single page can only clear the target
  // when *nothing* is filtered — impossible with the notability gate. The probe
  // therefore always missed and always backfilled, paying an extra sequential
  // round-trip for a branch never taken. Same request count, one less
  // round-trip.
  //
  // allSettled, not all: `tmdbGet` retries 429s but not timeouts or 5xx, and
  // with an all-or-nothing join a single bad page discards every person already
  // collected and fails the whole shelf. A short shelf beats no shelf.
  const settled = await Promise.allSettled(windowPages.map(fetchPage));

  // Partial failure degrades to a shorter shelf, but *total* failure must still
  // surface as an error rather than an empty-but-successful shelf: the route's
  // handleExternalAPIError is what turns a TMDB 429 into a 429 (with a real
  // Retry-After) instead of a silently blank section.
  //
  // Which rejection we rethrow decides the status the client sees, so pick the
  // most actionable one rather than whichever page happens to sit at index 0.
  // The window fails heterogeneously — during throttling a page can time out
  // (ECONNABORTED, no `.response`) while its siblings return 429. A timeout
  // matches none of handleExternalAPIError's branches and falls through to a
  // bare 500 with no Retry-After, so rethrowing index 0 would strip the backoff
  // signal PlexDrop reads whenever page 1 is the one that timed out.
  if (settled.every((r) => r.status === 'rejected')) {
    const reasons = settled.map((r) => (r as PromiseRejectedResult).reason);
    const isStatus = (e: unknown, code: number) =>
      axios.isAxiosError(e) && e.response?.status === code;
    throw (
      reasons.find((e) => isStatus(e, 429)) ??
      reasons.find((e) => axios.isAxiosError(e) && e.response !== undefined) ??
      reasons[0]
    );
  }

  let failedPages = 0;
  // Iterate in window order so the shelf stays deterministic and stops early
  // once the target is met (the requests are already issued either way).
  for (const [i, result] of settled.entries()) {
    if (result.status === 'rejected') {
      failedPages++;
      // Log a DESCRIPTION of the failure, never the AxiosError itself.
      // logger.warn sanitizes only its console copy; the Sentry copy takes the
      // raw arg, and maskSensitiveData masks by key name — it cannot reach the
      // api_key inside `error.request._header`, which is a plain string holding
      // the full request line. Passing `result.reason` here shipped the TMDB
      // key to Sentry in cleartext on every flaky page.
      logger.warn('TMDB /person/popular page failed', {
        page: windowPages[i],
        status: axios.isAxiosError(result.reason) ? result.reason.response?.status : undefined,
        code: axios.isAxiosError(result.reason) ? result.reason.code : undefined,
        message: result.reason instanceof Error ? result.reason.message : String(result.reason),
      });
      continue;
    }
    if (collectFrom(result.value)) break;
  }

  const people = collected.slice(0, POPULAR_PEOPLE_TARGET);
  logger.info(
    `Fetched ${people.length} quality popular people from TMDB (page ${safePage}); ` +
      `examined ${examined} candidates, dropped ${notabilityDrops} for notability, ` +
      `${noCreditDrops} with no named credit, ${unusableDrops} with no photo/adult`
  );
  if (people.length < POPULAR_PEOPLE_TARGET) {
    // Message string is kept constant and the numbers passed as a structured
    // arg: logger.warn forwards to Sentry using the message as the grouping
    // key, so interpolating counts here would fragment one recurring condition
    // into an unbounded stream of distinct Sentry issues.
    logger.warn('Popular people shelf under-filled', {
      got: people.length,
      target: POPULAR_PEOPLE_TARGET,
      tmdbPagesFetched: windowPages.length,
      tmdbPagesFailed: failedPages,
      examined,
      notabilityDrops,
      noCreditDrops,
      unusableDrops,
      remedy:
        'raise POPULAR_PEOPLE_FETCH_PAGES, or lower min_foreign_vote_count / min_foreign_tv_vote_count',
    });
  }

  // Cache page 1 only, and only from a CLEAN window.
  //
  // `failedPages === 0` is the load-bearing half. Before allSettled, any page
  // failure rejected the whole call and nothing was cached; now a partial
  // failure yields a short-but-successful shelf, and caching that pins it for
  // the full TTL (24h by default) for every user. A transient TMDB hiccup must
  // cost one slow request, not a day of a three-person shelf.
  //
  // `people.length > 0` still guards the all-pages-succeeded-but-empty case
  // (e.g. thresholds set so high nothing qualifies), which would otherwise pin
  // a blank shelf just as durably.
  if (safePage === 1 && failedPages === 0 && people.length > 0) {
    await apiCacheService.setCachedResponse(POPULAR_PEOPLE_CACHE_KEY, people);
  }

  return people;
}

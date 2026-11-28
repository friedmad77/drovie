import { Router } from 'express';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import jwt from 'jsonwebtoken';
import configHelper from '../../../shared/utils/configHelper';
import settingsService from '../../admin/services/settingsService';
import auditLogService from '../../admin/services/auditLogService';
import { pool } from '../../../shared/database/db';
import plexSearchService from '../../plex/services/plexSearchService';
import { createServiceLogger } from '../../../utils/logger';
import { handleExternalAPIError } from '../../../shared/utils/apiErrorHandler';
import { filterBlockedMovies } from '../../../shared/utils/blockedContentFilter';
import { passesLanguageNotability } from '../../../shared/utils/notabilityFilter';
import { passesRatingGate } from '../../../shared/utils/ratingGate';
import { processWithConcurrencyLimit } from '../../../shared/utils/concurrency';
import { posterUrl, backdropUrl, profileUrl } from '../../../shared/tmdb/imageUrls';

const logger = createServiceLogger('Search-Federated');
const PERSON_RESULT_LIMIT = 8;

const router = Router();

interface TMDBMovieHit {
  id: number;
  title: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date: string;
  vote_average: number;
  vote_count: number;
  genre_ids: number[];
  popularity: number;
  original_language: string;
  adult: boolean;
}

interface TMDBTVHit {
  id: number;
  name: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  first_air_date: string;
  vote_average: number;
  vote_count: number;
  genre_ids: number[];
  popularity: number;
  origin_country: string[];
  original_language: string;
  original_name: string;
}

interface TMDBPersonHit {
  id: number;
  name: string;
  profile_path: string | null;
  known_for_department: string;
  popularity: number;
}

interface FederatedMediaResult {
  id: number;
  media_type: 'movie' | 'tv';
  title: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date: string;
  vote_average: number;
  genre_ids: number[];
  popularity: number;
  isAvailableOnPlex: boolean;
  isManualOverride: boolean;
  isRequested: boolean;
}

interface FederatedPersonResult {
  id: number;
  name: string;
  profile_path: string | null;
  known_for_department: string;
  popularity: number;
}

// Rotten Tomatoes and content rating are intentionally not enriched here —
// each costs an extra TMDB call per result, and this endpoint runs on every
// keystroke. Detail view fetches them lazily.
// isOnWatchlist is not overlaid for the same reason: the Plex watchlist is
// fetched live per user and would dominate latency.
router.get('/', async (req, res) => {
  const { query, page } = req.query;

  if (!query || typeof query !== 'string') {
    return res.status(400).json({ error: 'Search query is required' });
  }

  const trimmedQuery = query.trim();
  if (trimmedQuery.length < 2) {
    return res.status(400).json({ error: 'Search query must be at least 2 characters' });
  }

  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    return res.status(503).json({
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured'
    });
  }

  const pageNum = Number.parseInt((page as string) ?? '1', 10) || 1;

  try {
    const filterAdultContent = await settingsService.shouldFilterAdultContent();

    const baseParams = {
      api_key: TMDB_API_KEY,
      query: trimmedQuery,
      include_adult: !filterAdultContent,
      language: 'en-US',
      page: pageNum
    };

    const [movieResp, tvResp, personResp] = await Promise.all([
      tmdbGet(`/search/movie`, { params: { ...baseParams, region: 'US' } }),
      tmdbGet(`/search/tv`, { params: baseParams }),
      tmdbGet(`/search/person`, { params: baseParams })
    ]);

    // Match the language/notability gate used by /api/movies/search and the
    // discovery/For-You shelves: keep English titles, and foreign titles that
    // clear the configured vote-count notability threshold (so e.g. Parasite
    // shows up). Previously this endpoint hard-coded original_language === 'en',
    // dropping every foreign film regardless of acclaim.
    const [minForeignVoteCount, minForeignTvVoteCount] = await Promise.all([
      configHelper.getMinForeignVoteCount(),
      configHelper.getMinForeignTvVoteCount(),
    ]);

    let filteredMovies: TMDBMovieHit[] = (movieResp.data.results ?? []).filter((m: TMDBMovieHit) =>
      m.release_date && m.release_date.trim() !== '' &&
      passesRatingGate(m) &&
      passesLanguageNotability(m, minForeignVoteCount) &&
      !m.adult
    );
    filteredMovies = await filterBlockedMovies(filteredMovies, 'federated search');

    const filteredTV: TMDBTVHit[] = (tvResp.data.results ?? []).filter((s: TMDBTVHit) =>
      s.first_air_date && s.first_air_date.trim() !== '' &&
      passesRatingGate(s) &&
      passesLanguageNotability(s, minForeignTvVoteCount)
    );

    const [movieResults, tvResults] = await Promise.all([
      enrichMoviesWithPlex(filteredMovies),
      enrichTVWithPlex(filteredTV)
    ]);

    const merged: FederatedMediaResult[] = [...movieResults, ...tvResults]
      .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));

    const authedUser = decodeOptionalUser(req.headers.authorization);
    if (authedUser !== null && merged.length > 0) {
      await applyRequestedOverlay(merged, authedUser.userId);
    }

    // People only appear on page 1 — TMDB's people-search ranking past the first
    // page is mostly noise for our use case.
    const people: FederatedPersonResult[] = pageNum === 1
      ? ((personResp.data.results ?? []) as TMDBPersonHit[])
        .filter((p) => p.profile_path)
        .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
        .slice(0, PERSON_RESULT_LIMIT)
        .map((p) => ({
          id: p.id,
          name: p.name,
          profile_path: profileUrl(p.profile_path) ?? null,
          known_for_department: p.known_for_department,
          popularity: p.popularity
        }))
      : [];

    // total_pages is the larger of the per-type pages so the client can keep
    // paging until both streams are exhausted.
    const totalPages = Math.max(
      movieResp.data.total_pages ?? 0,
      tvResp.data.total_pages ?? 0
    );
    const totalResults = (movieResp.data.total_results ?? 0) + (tvResp.data.total_results ?? 0);

    // Fire-and-forget — audit logging is analytics, not critical-path.
    if (authedUser !== null) {
      const requestContext = auditLogService.extractRequestContext(req);
      void auditLogService.logEventDirect({
        user_id: authedUser.userId,
        username: authedUser.username,
        event_type: 'search',
        event_category: 'search',
        event_data: {
          query: trimmedQuery,
          results_count: merged.length,
          people_count: people.length,
          total_results: totalResults,
          page: pageNum,
          source: 'federated'
        },
        ...requestContext
      }).catch((err) => logger.warn('Federated search audit log failed:', err));
    }

    return res.json({
      people,
      results: merged,
      page: pageNum,
      total_pages: totalPages,
      total_results: totalResults
    });
  } catch (error) {
    logger.error(`Federated search failed for query "${trimmedQuery}":`, error);
    return handleExternalAPIError(error, res, 'TMDB', logger);
  }
});

// Pre-fetches all manual-override rows for a set of tmdb_ids in one query and
// returns a Map. The federated search hot path otherwise issues one DB query
// per result (40+ per page); this collapses it to one.
async function fetchOverrideMap(table: 'plex_availability' | 'plex_tv_availability', tmdbIds: number[]): Promise<Map<number, boolean>> {
  if (tmdbIds.length === 0) return new Map();
  try {
    const result = await pool.query(
      `SELECT tmdb_id, is_available FROM ${table} WHERE tmdb_id = ANY($1::int[])`,
      [tmdbIds]
    );
    return new Map(result.rows.map((r) => [r.tmdb_id, r.is_available]));
  } catch (err) {
    logger.error(`Failed to load ${table} overrides:`, err);
    return new Map();
  }
}

async function enrichMoviesWithPlex(hits: TMDBMovieHit[]): Promise<FederatedMediaResult[]> {
  const overrides = await fetchOverrideMap('plex_availability', hits.map((m) => m.id));

  // Concurrency-limited so live Plex search calls (for misses) don't fan out
  // to 20+ parallel requests against the user's Plex server.
  return processWithConcurrencyLimit(
    hits,
    async (m) => {
      const releaseYear = m.release_date ? Number.parseInt(m.release_date.slice(0, 4), 10) : undefined;
      const override = overrides.get(m.id);

      let isAvailable = override ?? false;
      const isManualOverride = override !== undefined;
      if (!isManualOverride) {
        try {
          isAvailable = await plexSearchService.isMovieAvailable(m.title, releaseYear, m.id);
        } catch (err) {
          logger.error(`Plex check failed for movie "${m.title}":`, err);
        }
      }

      return {
        id: m.id,
        media_type: 'movie' as const,
        title: m.title,
        overview: m.overview,
        poster_path: posterUrl(m.poster_path) ?? null,
        backdrop_path: backdropUrl(m.backdrop_path) ?? null,
        release_date: m.release_date,
        vote_average: m.vote_average,
        genre_ids: m.genre_ids ?? [],
        popularity: m.popularity,
        isAvailableOnPlex: isAvailable,
        isManualOverride,
        isRequested: false
      };
    },
    { concurrency: 3, delayBetweenBatches: 200 }
  );
}

async function enrichTVWithPlex(hits: TMDBTVHit[]): Promise<FederatedMediaResult[]> {
  const overrides = await fetchOverrideMap('plex_tv_availability', hits.map((s) => s.id));

  return processWithConcurrencyLimit(
    hits,
    async (s) => {
      const releaseYear = s.first_air_date ? Number.parseInt(s.first_air_date.slice(0, 4), 10) : undefined;
      const override = overrides.get(s.id);

      let isAvailable = override ?? false;
      const isManualOverride = override !== undefined;
      if (!isManualOverride) {
        try {
          isAvailable = await plexSearchService.isTVShowAvailable(s.name, releaseYear);
        } catch (err) {
          logger.error(`Plex check failed for TV show "${s.name}":`, err);
        }
      }

      return {
        id: s.id,
        media_type: 'tv' as const,
        title: s.name,
        overview: s.overview,
        poster_path: posterUrl(s.poster_path) ?? null,
        backdrop_path: backdropUrl(s.backdrop_path) ?? null,
        release_date: s.first_air_date,
        vote_average: s.vote_average,
        genre_ids: s.genre_ids ?? [],
        popularity: s.popularity,
        isAvailableOnPlex: isAvailable,
        isManualOverride,
        isRequested: false
      };
    },
    { concurrency: 3, delayBetweenBatches: 200 }
  );
}

function decodeOptionalUser(authHeader: string | undefined): { userId: number; username: string } | null {
  if (!authHeader) return null;
  try {
    const token = authHeader.replace('Bearer ', '');
    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as { userId: number; username: string };
    return { userId: decoded.userId, username: decoded.username };
  } catch {
    return null;
  }
}

async function applyRequestedOverlay(results: FederatedMediaResult[], userId: number): Promise<void> {
  const movieIds = results.filter((r) => r.media_type === 'movie').map((r) => r.id);
  if (movieIds.length === 0) return;
  // requests table stores the movie's tmdb_id; TV shows currently use a
  // separate flow that we'd need to join on tv_shows.tmdb_id — skip TV for v1.
  try {
    const requested = await pool.query(
      `SELECT tmdb_id FROM requests
       WHERE user_id = $1
         AND tmdb_id = ANY($2::int[])
         AND archived_at IS NULL`,
      [userId, movieIds]
    );
    const set = new Set<number>(requested.rows.map((r) => r.tmdb_id));
    for (const result of results) {
      if (result.media_type === 'movie' && set.has(result.id)) {
        result.isRequested = true;
      }
    }
  } catch (err) {
    logger.warn(`isRequested overlay failed for user ${userId}:`, err);
  }
}

export default router;

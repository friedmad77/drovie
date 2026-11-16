// Personalization DTOs (PlexDrop Phase 3)
//
// Mirrors the schema defined in migrations 163-165. The `kind` and `source`
// unions match the CHECK constraints on `taste_signals` exactly — keep in sync
// if the migration is amended.

export type TasteSignalKind =
  | 'like'
  | 'dislike'
  | 'watched'
  | 'abandoned'
  | 'requested'
  | 'request_cancelled'
  | 'watchlist_add'
  | 'watchlist_remove'
  | 'this_or_that_pick'
  | 'this_or_that_drop';

export type TasteSignalSource = 'explicit' | 'implicit' | 'survey';

export type MediaType = 'movie' | 'tv' | 'person';

export interface TasteSignal {
  tmdbId: number;
  mediaType: MediaType;
  kind: TasteSignalKind;
  source: TasteSignalSource;
  weight: number;        // -1.0 … +1.0; server clamps defensively
  occurredAt?: string;   // ISO 8601; defaults to NOW() when omitted
}

export interface TasteSignalBatch {
  signals: TasteSignal[];
}

export interface UserTastePreferences {
  mutedGenreIds: number[];
  boostedGenreIds: number[];
  personalizationEnabled: boolean;
}

export interface UserTastePreferencesResponse extends UserTastePreferences {
  // TMDB genre catalog inlined so the client doesn't fetch it separately.
  availableGenres: { id: number; name: string }[];
}

export type UserTastePreferencesUpdate = Partial<UserTastePreferences>;

// Default weights for implicit signals — kept here so service code and the
// migration backfill stay in sync.
export const IMPLICIT_WEIGHTS: Record<TasteSignalKind, number> = {
  like: 1.0,
  dislike: -1.0,
  watched: 0.7,
  abandoned: -0.2,
  requested: 0.6,
  request_cancelled: -0.2,
  watchlist_add: 0.3,
  watchlist_remove: -0.1,
  this_or_that_pick: 0.4,
  this_or_that_drop: -0.1,
};

// promptSurvey threshold — when a user has fewer than this many signals,
// /discover/for-you returns promptSurvey: true so the client shows the
// onboarding card. Tunable in one place.
export const SURVEY_PROMPT_SIGNAL_THRESHOLD = 5;

// ============================================================================
// /discover/for-you aggregator types
// ============================================================================

/**
 * Stable identifiers for each shelf generator. Used as the prefix in
 * PersonalizedSection.id and as the `source` tag for telemetry. Keeping
 * them in one place makes it impossible to typo a string in the route or
 * the tests and quietly break the iOS client's per-shelf affordances.
 */
export const SHELF_ID = {
  becauseWatched: 'for-you:because-watched',
  becauseLiked: 'for-you:because-liked',
  becauseRequested: 'for-you:because-requested',
  becauseWatchedTv: 'for-you:because-watched-tv',
  becauseYouLikeActor: 'for-you:because-you-like',
  becauseYouLikeDirector: 'for-you:because-you-like-director',
  inferredPerson: 'for-you:inferred-person',
  topGenre: 'for-you:top-genre',
  comingSoon: 'for-you:coming-soon',
  recentlyAvailable: 'for-you:recently-available',
  trendingInTopGenre: 'for-you:trending-in-top-genre',
} as const;

/**
 * Cold-start threshold for the warm-up fallback shelf. When the user has at
 * least one positive signal but the vector is still too thin to produce real
 * "Because you watched X" shelves, the aggregator injects a single
 * "Trending in [top genre]" shelf so iOS never renders an empty Band 2
 * alongside the survey CTA.
 */
export const COLD_START_FALLBACK_MIN_SIGNALS = 1;

// ============================================================================
// Survey batch types — used by GET /api/taste/survey/pairs
// ============================================================================

/**
 * Pair-selection strategy. The server chooses based on the user's current
 * signal count; the response echoes which strategy was used so the client
 * can adjust its UI copy ("Help us learn your taste" vs "Refining your
 * profile").
 *
 * - `coverage`: cold-start (< COVERAGE_TO_GAP_FILL_SIGNAL_THRESHOLD signals).
 *   Pairs span maximally-different primary genres so each tap resolves the
 *   user's stance on a distinct corner of the taste space.
 * - `gap-fill`: warm (≥ threshold). Pairs are drawn from genres where the
 *   user's vector has the least signal — closing uncertainty rather than
 *   re-confirming known preferences.
 */
export type SurveyStrategy = 'coverage' | 'gap-fill';

/**
 * Threshold at which the server flips from coverage-sweep to gap-fill pair
 * selection. Below this, we still have huge uncertainty about the user's
 * taste and need broad sampling; above it, we sharpen the picture.
 */
export const COVERAGE_TO_GAP_FILL_SIGNAL_THRESHOLD = 10;

/**
 * Max pairs the batched survey endpoint will return per request. iOS should
 * fetch fewer than this for a session (10 is the recommended default) and
 * call again only if the user keeps swiping past the batch.
 */
export const SURVEY_BATCH_MAX = 20;
export const SURVEY_BATCH_DEFAULT = 10;

export type RecommendationConfidence = 'low' | 'medium' | 'high';

/**
 * One Band-2 shelf in the for-you response. Shape mirrors `BatchSection` from
 * /discover/sections so the iOS client renders both bands through the same
 * pipeline. `id` is unique per generator so the client can dedupe / scroll
 * to a known shelf.
 */
export interface PersonalizedSection {
  id: string;          // e.g. "for-you:because-watched:550"
  title: string;       // e.g. "Because you watched Fight Club"
  type: 'media';       // future: 'people' for actor spotlights
  source: string;      // generator name — for telemetry / debugging
  mediaType: MediaType; // movie vs tv — used for dedup / client routing
  reason?: string;     // short explanation shown below the shelf title
  confidence?: RecommendationConfidence;
  items: unknown[];    // enriched Movie[] or TVShow[] from internal endpoints
}

export interface ForYouResponse {
  sections: PersonalizedSection[];
  /**
   * One-line "why am I seeing these?" shown inline in the web client's profile
   * bar. Null when the user's signals point nowhere specific yet.
   */
  tasteDriver?: string | null;
  /**
   * Top genres as display labels, strongest first (at most 3). Drives the
   * genre chips on the web For You taste hero. Empty with no signals.
   */
  tasteGenres?: string[];
  promptSurvey: boolean;       // true when user has < SURVEY_PROMPT_SIGNAL_THRESHOLD signals
  generatedAt: string;         // ISO — for client cache freshness display
}

/**
 * The user's taste vector, derived from `taste_signals` with recency decay.
 * Lightweight by design — ranks against genres + title weights only.
 */
/**
 * One title in the user's taste vector. `kinds` preserves which signal types
 * contributed to the weight so shelf generators can filter by intent — e.g.
 * "Because you watched X" should seed only from titles the user actually
 * watched/liked, not from titles with a `requested` signal.
 */
export interface SeedTitle {
  tmdbId: number;
  mediaType: MediaType;
  weight: number;
  kinds: TasteSignalKind[];
}

export interface TasteVector {
  // Per-genre score, sorted descending. genreId → cumulative weighted score.
  // Negative scores represent net-disliked genres.
  genreScores: Map<number, number>;
  // Top positively-weighted titles, used as seeds for becauseYouWatched /
  // becauseYouRequested. Sorted by weight desc.
  positiveTitles: SeedTitle[];
  // Net-negative titles (dislikes, abandoned, cancelled requests). Sorted by
  // weight asc (most-negative first). Used only to exclude obvious no-gos
  // from shelves — never seeds a recommendation.
  negativeTitles: SeedTitle[];
  // Total signal count — drives `promptSurvey`.
  totalSignals: number;
  // Mute/boost preferences applied on top of the raw vector.
  mutedGenreIds: Set<number>;
  boostedGenreIds: Set<number>;
  personalizationEnabled: boolean;
}

/**
 * Recency decay half-life. A signal from N days ago contributes
 *   weight × 0.5^(ageDays / TASTE_HALF_LIFE_DAYS)
 * so a 90-day-old signal weighs half as much as a fresh one.
 */
export const TASTE_HALF_LIFE_DAYS = 90;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function recencyDecay(occurredAt: Date, now: number = Date.now()): number {
  const ageDays = Math.max(0, (now - occurredAt.getTime()) / MS_PER_DAY);
  return Math.pow(0.5, ageDays / TASTE_HALF_LIFE_DAYS);
}

/**
 * Minimum items a shelf must produce before it's included in the response.
 * Shelves below this threshold are dropped silently — better empty than
 * embarrassing.
 */
export const MIN_SHELF_SIZE = 6;

/**
 * Cap on personalized sections returned per request (matches default `?limit`).
 */
export const DEFAULT_FOR_YOU_LIMIT = 10;

// ============================================================================
// Director recommendations — GET /api/taste/directors
// ============================================================================

/**
 * One representative title that contributed a director to the user's ranking.
 * Mirrors the lightweight title shape used elsewhere so the client can render
 * a poster row under the director without a second fetch.
 */
export interface RecommendedDirectorTitle {
  tmdbId: number;
  mediaType: MediaType;       // 'movie' | 'tv' — the title the director worked on
  title: string;
  posterPath: string | null;  // TMDB path; clients prepend the image base URL
}

/**
 * A director the user likely likes, inferred from positive taste signals on
 * titles the director worked on (recency-decayed), plus any explicit person
 * thumb the user has applied. `thumb` reflects the user's current explicit
 * mark on this director (stored as a `media_type='person'` taste signal) so
 * the client can render filled thumb state without a separate /explicit-marks
 * round-trip.
 */
export interface RecommendedDirector {
  tmdbId: number;                       // TMDB person id
  name: string;
  profilePath: string | null;          // TMDB path; clients prepend image base URL
  score: number;                        // ranking score (decayed signal sum + thumb boost)
  titleCount: number;                   // # of the user's positive titles this director worked on
  titles: RecommendedDirectorTitle[];   // up to PERSON_TITLES_COUNT representative titles
  thumb: 'up' | 'down' | null;          // user's current explicit mark on this director
}

export interface RecommendedDirectorsResponse {
  directors: RecommendedDirector[];
  generatedAt: string;                  // ISO — for client cache freshness display
}

// Frontend mirrors of the backend personalization DTOs.
// Keep in sync with backend/src/features/personalization/types/index.ts and
// the migrations in backend/src/shared/database/db/migrations/163-165.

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
  weight: number;
  occurredAt?: string;
}

export interface ExplicitMarksResponse {
  likedTmdbIds: number[];
  dislikedTmdbIds: number[];
}

export interface UserTastePreferences {
  mutedGenreIds: number[];
  boostedGenreIds: number[];
  personalizationEnabled: boolean;
}

export interface UserTastePreferencesResponse extends UserTastePreferences {
  availableGenres: { id: number; name: string }[];
}

export type UserTastePreferencesUpdate = Partial<UserTastePreferences>;

export type RecommendationConfidence = 'low' | 'medium' | 'high';

export interface PersonalizedSection {
  id: string;
  title: string;
  type: 'media';
  source: string;
  mediaType: MediaType;
  reason?: string;
  confidence?: RecommendationConfidence;
  items: unknown[];
}

export interface ForYouResponse {
  sections: PersonalizedSection[];
  /** One-line "why am I seeing these?" rendered inline in the profile bar. */
  tasteDriver?: string | null;
  /**
   * Top genres as display labels, strongest first (at most 3). Drives the
   * genre chips on the web For You taste hero. Empty with no signals.
   */
  tasteGenres?: string[];
  promptSurvey: boolean;
  generatedAt: string;
}

// Per-title explicit state derived from /taste/explicit-marks. 'none' means
// the user hasn't tapped like or dislike on this title.
export type ExplicitMark = 'none' | 'liked' | 'disliked';

// "This or That" survey card returned by /taste/survey/next.
export interface SurveyCard {
  tmdbId: number;
  title: string;
  posterPath: string | null;
  releaseDate: string | null;
  overview: string;
  popularity: number;
}

export interface SurveyPair {
  a: SurveyCard;
  b: SurveyCard;
}

export interface SurveyNextResponse {
  // null when the candidate pool is exhausted (the user has signaled on
  // every popular title in the rotation) or when TMDB is unavailable.
  pair: SurveyPair | null;
}

export interface SurveyStatus {
  lastPairSeenAt: string | null;
}

// ============================================================================
// Rate queue — the "Sharpen your picks" shelf (PLX-337)
// ============================================================================

/** A title the user watched on Plex but hasn't rated. */
export interface RateQueueItem {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  title: string;
  year: number | null;
  posterPath: string | null;
}

export interface RateQueueResponse {
  items: RateQueueItem[];
}

// ============================================================================
// Taste Profile (the LLM-summarized taste portrait page)
// ============================================================================

export interface ProfileTitleReference {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  title: string;
  year: number | null;
  posterPath: string | null;
  genreIds: number[];
  kinds: TasteSignalKind[];
}

export interface ProfilePersonReference {
  tmdbId: number;
  name: string;
  profilePath: string | null;
  knownForDepartment: string | null;
  score: number;
}

export interface ProfileGenreScore {
  genreId: number;
  genreName: string | null;
  score: number;
  mediaType: 'movie' | 'tv';
}

export interface ProfileDecadeBucket {
  decade: number;
  count: number;
}

export interface StructuredTasteProfile {
  signalCount: number;
  firstSignalAt: string | null;
  lastSignalAt: string | null;
  topGenres: ProfileGenreScore[];
  topPeople: ProfilePersonReference[];
  recentLoves: ProfileTitleReference[];
  skips: ProfileTitleReference[];
  decadeHistogram: ProfileDecadeBucket[];
  positiveSignalCount: number;
  negativeSignalCount: number;
}

export interface TasteSummaryParagraph {
  text: string;
  referencedTmdbIds: number[];
}

export interface TasteSummary {
  headline: string;
  paragraphs: TasteSummaryParagraph[];
  tone: string;
}

export interface TasteProfileResponse {
  structured: StructuredTasteProfile;
  summary: TasteSummary | null;
  generatedAt: string | null;
  signalCountAtGeneration: number | null;
  isStale: boolean;
  minSignalsRequired: number;
  regenThreshold: number;
}

export interface AdminTasteProfileResponse extends TasteProfileResponse {
  targetUsername: string;
}

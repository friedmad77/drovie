/**
 * Franchise entries for the Related Shows shelf: the TV counterpart of
 * `movies/services/movieCollectionService`.
 *
 * ## Why this exists
 *
 * The shelf's sources, Trakt `/shows/:imdb/related` and TMDB `/tv/:id/similar`,
 * are recommendation engines. Neither reliably returns a show's own spinoffs,
 * prequels and sequels, so Breaking Bad's shelf can miss Better Call Saul.
 * Movies solve this with TMDB collections, but TMDB has no collections for TV,
 * and nothing else in its TV data links a show to its spinoffs (creators,
 * networks and keywords all differ across a franchise).
 *
 * ## Why a hand-picked list
 *
 * With no TMDB field to read, the families below are the source of truth. Each
 * id was checked against TMDB's `/search/tv` on 2026-11-28 (name and first air
 * year, picking the real series over same-named specials, podcasts and
 * featurettes). A show belongs to at most one family; a test enforces it.
 * Add a family by appending to `TV_FRANCHISES`, checking each id on
 * themoviedb.org first.
 *
 * ## Caching
 *
 * The enriched members are cached per *family* under `tv_franchise_enriched`,
 * so every show in a family shares one entry. A show in no family costs no
 * TMDB call and no DB read. A family whose fetch partly failed is served but
 * not cached, so the missing members return on the next view. Plex
 * availability is NOT part of the cached payload: the route refreshes it at
 * serve time, like every other item on the shelf.
 */

import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import { processWithConcurrencyLimit } from '../../../shared/utils/concurrency';
import { pool } from '../../../shared/database/db';
import ApiResponseCacheService from '../../admin/services/apiResponseCacheService';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('TVFranchise');
const apiCacheService = new ApiResponseCacheService(pool);

export const FRANCHISE_CACHE_TYPE = 'tv_franchise_enriched';

/** Most franchise entries to show, so a 13-show franchise can't take over the shelf. */
export const MAX_FRANCHISE_SHOWS = 10;

const ENRICH_CONCURRENCY = 3;

export interface TVFranchiseDef {
  /** Stable id; also the cache identifier. */
  key: string;
  title: string;
  /** TMDB TV ids, any order: display order comes from first air date. */
  showIds: number[];
}

export const TV_FRANCHISES: TVFranchiseDef[] = [
  { key: 'breaking-bad', title: 'Breaking Bad', showIds: [1396, 60059] },
  { key: 'game-of-thrones', title: 'Game of Thrones', showIds: [1399, 94997, 224372] },
  {
    key: 'walking-dead', title: 'The Walking Dead',
    showIds: [1402, 62286, 94305, 136248, 194583, 211684, 206586],
  },
  {
    key: 'star-trek', title: 'Star Trek',
    // 1992 is The Animated Series (TMDB names it plain "Star Trek", 1973).
    showIds: [253, 1992, 655, 580, 1855, 314, 67198, 85949, 85948, 103516, 106393, 223530],
  },
  {
    key: 'star-wars', title: 'Star Wars',
    showIds: [4194, 60554, 79093, 82856, 105971, 115036, 92830, 83867, 203085, 114461, 114479, 202879],
  },
  { key: 'law-and-order', title: 'Law & Order', showIds: [549, 2734, 4601, 3357, 106158] },
  {
    key: 'ncis', title: 'NCIS',
    showIds: [4614, 17610, 61387, 124271, 157950, 243006, 247732],
  },
  { key: 'one-chicago', title: 'One Chicago', showIds: [44006, 58841, 62650, 67993] },
  { key: 'csi', title: 'CSI', showIds: [1431, 1620, 2458, 61811, 122194] },
  { key: 'criminal-minds', title: 'Criminal Minds', showIds: [4057, 32200, 64481] },
  { key: 'fbi', title: 'FBI', showIds: [80748, 94372, 121658] },
  { key: '9-1-1', title: '9-1-1', showIds: [75219, 89393, 284838] },
  { key: 'greys-anatomy', title: "Grey's Anatomy", showIds: [1416, 3172, 76773] },
  { key: 'yellowstone', title: 'Yellowstone', showIds: [73586, 118357, 157744, 225891] },
  { key: 'dexter', title: 'Dexter', showIds: [1405, 131927, 219937, 259909] },
  { key: 'the-boys', title: 'The Boys', showIds: [76479, 152483, 205715, 259878] },
  { key: 'arrowverse', title: 'Arrowverse', showIds: [1412, 60735, 62643, 62688, 89247] },
  { key: 'buffy', title: 'Buffyverse', showIds: [95, 2426] },
  { key: 'stargate', title: 'Stargate', showIds: [4629, 2290, 5148] },
  { key: 'vampire-diaries', title: 'The Vampire Diaries', showIds: [18165, 46896, 79460] },
  { key: 'big-bang-theory', title: 'The Big Bang Theory', showIds: [1418, 71728, 243875] },
  { key: 'sons-of-anarchy', title: 'Sons of Anarchy', showIds: [1409, 76231] },
  { key: 'power', title: 'Power', showIds: [54650, 97890, 124394, 119845] },
  { key: 'battlestar-galactica', title: 'Battlestar Galactica', showIds: [501, 71365, 1972, 877] },
  { key: 'cheers', title: 'Cheers', showIds: [141, 3452, 195241] },
  { key: 'doctor-who', title: 'Doctor Who', showIds: [121, 57243, 239770, 424, 203] },
  { key: 'avatar', title: 'Avatar: The Last Airbender', showIds: [246, 33880, 82452] },
  { key: 'the-witcher', title: 'The Witcher', showIds: [71912, 106541] },
  { key: 'pretty-little-liars', title: 'Pretty Little Liars', showIds: [31917, 46958, 79863, 110531] },
  { key: 'gossip-girl', title: 'Gossip Girl', showIds: [1395, 95249] },
];

const FRANCHISE_BY_SHOW = new Map<number, TVFranchiseDef>();
for (const f of TV_FRANCHISES) {
  for (const id of f.showIds) FRANCHISE_BY_SHOW.set(id, f);
}

/** The family this show belongs to, or null. Pure. */
export function findFranchise(showId: number): TVFranchiseDef | null {
  return FRANCHISE_BY_SHOW.get(showId) ?? null;
}

/** A franchise member as cached: TMDB `/tv/:id` plus the US content rating. */
export interface FranchiseShow {
  id: number;
  name?: string;
  first_air_date?: string;
  content_rating?: string;
  [key: string]: unknown;
}

/**
 * Order members for display: first air date, oldest first, with undated
 * (usually unannounced) shows last. Drops the show being viewed and caps the
 * count. Pure.
 */
export function orderFranchiseShows<T extends { id: number; first_air_date?: string }>(
  shows: T[],
  currentShowId: number,
): T[] {
  return shows
    .filter(s => s.id !== currentShowId)
    .sort((a, b) => {
      const ad = a.first_air_date || '';
      const bd = b.first_air_date || '';
      if (!ad && !bd) return 0;
      if (!ad) return 1;
      if (!bd) return -1;
      return ad.localeCompare(bd);
    })
    .slice(0, MAX_FRANCHISE_SHOWS);
}

/**
 * Franchise members first, then the recommendation results, dropping
 * duplicates (by TMDB id, first occurrence wins) and the show being viewed.
 */
export function mergeFranchiseFirst<T extends { id: number }>(
  franchiseShows: T[],
  related: T[],
  currentShowId: number,
): T[] {
  const seen = new Set<number>([currentShowId]);
  const out: T[] = [];
  for (const show of [...franchiseShows, ...related]) {
    if (seen.has(show.id)) continue;
    seen.add(show.id);
    out.push(show);
  }
  return out;
}

/** One member from TMDB, or null when the fetch failed. */
async function fetchMember(showId: number, apiKey: string): Promise<FranchiseShow | null> {
  try {
    const response = await tmdbGet<Record<string, unknown> & {
      id: number;
      adult?: boolean;
      content_ratings?: { results?: Array<{ iso_3166_1: string; rating?: string }> };
    }>(`/tv/${showId}`, {
      params: { api_key: apiKey, language: 'en-US', append_to_response: 'content_ratings' },
      timeout: 5000,
    });
    const { content_ratings: ratings, ...show } = response.data;
    const usRating = ratings?.results?.find(r => r.iso_3166_1 === 'US')?.rating || undefined;
    return { ...show, content_rating: usRating } as FranchiseShow;
  } catch (error) {
    logger.warn(`Could not fetch TMDB data for franchise show ${showId}:`, error);
    return null;
  }
}

/**
 * The other shows in this show's franchise, in first-air order, without Plex
 * availability (the caller refreshes that). Returns `[]` for a show in no
 * family, and on any failure: franchise entries are an addition to the shelf
 * and must never take the rest of it down.
 */
export async function getFranchiseShows(showId: number, apiKey: string | null | undefined): Promise<FranchiseShow[]> {
  const franchise = findFranchise(showId);
  if (!franchise || !apiKey) return [];
  try {
    const cached = await apiCacheService.getCachedResponse(FRANCHISE_CACHE_TYPE, franchise.key) as FranchiseShow[] | null;
    if (Array.isArray(cached)) return orderFranchiseShows(cached, showId);

    const fetched = await processWithConcurrencyLimit(
      franchise.showIds,
      (id: number) => fetchMember(id, apiKey),
      { concurrency: ENRICH_CONCURRENCY, retries: 0 },
    );
    const loaded = fetched.filter((s): s is FranchiseShow => s !== null);
    const members = loaded.filter(s => !s.adult);
    const failed = franchise.showIds.length - loaded.length;
    if (failed === 0) {
      await apiCacheService.setCachedResponse(FRANCHISE_CACHE_TYPE, members, franchise.key);
      logger.debug(`📦 Cached ${members.length} show(s) for the ${franchise.title} franchise`);
    } else {
      logger.info(`Not caching the ${franchise.title} franchise: ${failed} show(s) failed to load`);
    }
    return orderFranchiseShows(members, showId);
  } catch (error) {
    logger.warn(`Could not load franchise for TV show ${showId}:`, error);
    return [];
  }
}

import { GraphQLError } from 'graphql';
import {
  getContentRatings,
  getViewerCap,
  isAllowedUnderCap,
  describeCap,
  RESTRICTED_CODE,
  refKey,
  type MediaRef,
  type RatingCap,
} from '../../features/parental';
import type { GraphQLContext } from './context/types';

/**
 * Kid accounts on GraphQL (PLX-291, PLX-399 L2).
 *
 * REST browse routes are filtered by `kidContentFilter`, which finds titles by
 * their TMDB snake_case shape. GraphQL resolvers return camelCase objects that
 * shape-matching can't see, so the browse queries are wrapped here instead,
 * each with the media type it is known to return. Like the REST side, a cap
 * that can't be read refuses rather than serving unfiltered results.
 */

type Resolver = (parent: unknown, args: Record<string, unknown>, context: GraphQLContext, info: unknown) => unknown;
type Media = 'movie' | 'tv';

function restricted(cap: RatingCap): GraphQLError {
  return new GraphQLError(`This title is rated above ${describeCap(cap)}, so it isn't available on your account.`, {
    extensions: { code: 'CONTENT_RATING_RESTRICTED', restrictedCode: RESTRICTED_CODE },
  });
}

async function capFor(context: GraphQLContext): Promise<RatingCap | null> {
  const userId = context.user?.id;
  if (userId == null) return null;
  try {
    return await getViewerCap(userId);
  } catch {
    throw new GraphQLError('Could not check age ratings. Try again in a moment.', {
      extensions: { code: 'SERVICE_UNAVAILABLE' },
    });
  }
}

function idOf(o: Record<string, unknown>): number | null {
  const raw = o.tmdbId ?? o.tmdb_id ?? o.id;
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

function mediaOf(o: Record<string, unknown>, fixed?: Media): Media | null {
  if (fixed) return fixed;
  const declared = String(o.mediaType ?? o.media_type ?? '').toLowerCase();
  return declared === 'movie' || declared === 'tv' ? declared : null;
}

/**
 * Drop every array element that is a title above the cap. With `fixed`, every
 * object carrying an id in the given arrays counts as that media type; without
 * it, only objects that declare `mediaType` do (credits, list items).
 */
export async function pruneForCap(node: unknown, cap: RatingCap, fixed?: Media): Promise<unknown> {
  const refs = new Map<string, MediaRef>();
  const refOf = (item: unknown, depth: number): MediaRef | null => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    // With a fixed type, only the top-level result items are titles; nested
    // objects (genres, cast, companies) carry ids that aren't TMDB title ids.
    if (fixed && depth > 2) return null;
    const o = item as Record<string, unknown>;
    const mediaType = mediaOf(o, fixed);
    const tmdbId = idOf(o);
    return mediaType && tmdbId ? { mediaType, tmdbId } : null;
  };
  const visit = (n: unknown, depth: number) => {
    if (depth > 8 || !n || typeof n !== 'object') return;
    if (Array.isArray(n)) {
      for (const item of n) {
        const ref = refOf(item, depth);
        if (ref) refs.set(refKey(ref), ref);
        visit(item, depth + 1);
      }
      return;
    }
    for (const v of Object.values(n as Record<string, unknown>)) visit(v, depth + 1);
  };
  visit(node, 0);
  if (refs.size === 0) return node;

  const ratings = await getContentRatings([...refs.values()]);
  const ratingOf = (ref: MediaRef) => ratings.get(refKey(ref));

  const prune = (n: unknown, depth: number): unknown => {
    if (depth > 8 || !n || typeof n !== 'object') return n;
    if (Array.isArray(n)) {
      return n
        .filter((item) => {
          const ref = refOf(item, depth);
          return !ref || isAllowedUnderCap(ratingOf(ref), cap);
        })
        .map((item) => prune(item, depth + 1));
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(n as Record<string, unknown>)) out[k] = prune(v, depth + 1);
    return out;
  };
  return prune(node, 0);
}

async function assertTitleAllowed(ref: MediaRef, cap: RatingCap): Promise<void> {
  const ratings = await getContentRatings([ref]);
  const rating = ratings.get(refKey(ref));
  if (!isAllowedUnderCap(rating, cap)) throw restricted(cap);
}

const DETAIL_QUERIES: Record<string, (args: Record<string, unknown>) => MediaRef> = {
  movie: (a) => ({ mediaType: 'movie', tmdbId: Number(a.id) }),
  tvShow: (a) => ({ mediaType: 'tv', tmdbId: Number(a.id) }),
  tvShowSeason: (a) => ({ mediaType: 'tv', tmdbId: Number(a.tvShowId) }),
};

const LIST_QUERIES: Record<string, Media | undefined> = {
  searchMovies: 'movie',
  relatedMovies: 'movie',
  searchTVShows: 'tv',
  relatedTVShows: 'tv',
  person: undefined,
  personEnrichedCredits: undefined,
  listItems: undefined,
  curatedList: undefined,
  curatedLists: undefined,
  pinnedLists: undefined,
};

/** Wrap the browse queries in `query` so a capped account only sees what its cap allows. */
export function withKidCap<T extends Record<string, unknown>>(query: T): T {
  const wrapped: Record<string, unknown> = { ...query };
  for (const [name, refFor] of Object.entries(DETAIL_QUERIES)) {
    const inner = query[name] as Resolver | undefined;
    if (!inner) continue;
    wrapped[name] = async (parent: unknown, args: Record<string, unknown>, context: GraphQLContext, info: unknown) => {
      const cap = await capFor(context);
      if (cap) await assertTitleAllowed(refFor(args), cap);
      return inner(parent, args, context, info);
    };
  }
  for (const [name, fixed] of Object.entries(LIST_QUERIES)) {
    const inner = query[name] as Resolver | undefined;
    if (!inner) continue;
    wrapped[name] = async (parent: unknown, args: Record<string, unknown>, context: GraphQLContext, info: unknown) => {
      const cap = await capFor(context);
      const result = await inner(parent, args, context, info);
      return cap ? pruneForCap(result, cap, fixed) : result;
    };
  }
  return wrapped as T;
}

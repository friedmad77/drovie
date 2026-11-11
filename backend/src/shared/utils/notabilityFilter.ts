/**
 * Notability filter — the single foreign-language gate for the whole app.
 *
 * One rule applied identically to movie search, discovery shelves, TV shelves,
 * For You, and the Popular People shelf: English-language titles always pass;
 * non-English titles must clear a configurable TMDB `vote_count` floor, a
 * stable proxy for "did this reach a wide audience". Well-known foreign
 * films/shows (Parasite, Amélie) pass; the obscure long tail does not.
 *
 * Popular People applies it indirectly — a person qualifies when enough of
 * their `known_for` credits pass. That shelf owns its own credit-count rule
 * (see features/movies/services/popularPeopleService.hasNotableWork); this
 * module only decides whether an individual title clears the language bar.
 *
 * Items with no `original_language` are KEPT — they can't be classified
 * (e.g. Plex-sourced "recently available" items that never carried a TMDB
 * language code), and dropping them would silently empty those shelves.
 *
 * Movies and TV use SEPARATE thresholds because TV vote counts run much lower
 * (`kind` selects which). A threshold of 0 admits all languages.
 *
 * Replaces the previous two mechanisms: the hardcoded `original_language === 'en'`
 * search filter and the #117 allowlist (filter_foreign_content/allowed_languages).
 */

import configHelper from './configHelper';
import { createServiceLogger } from '../../utils/logger';

const logger = createServiceLogger('NotabilityFilter');

export type NotabilityKind = 'movie' | 'tv';

/**
 * Pure predicate. English (case-insensitive) or unclassifiable items pass;
 * non-English items must meet `minForeignVoteCount`. Exported for callers that
 * filter inline (e.g. For You's dedup loop) and for the list helper below.
 */
export function passesLanguageNotability(
  item: { original_language?: string; vote_count?: number },
  minForeignVoteCount: number,
): boolean {
  const lang = item.original_language;
  if (!lang || lang.toLowerCase() === 'en') return true; // English / unclassifiable → keep
  if (minForeignVoteCount <= 0) return true; // 0 = allow all languages
  return (item.vote_count ?? 0) >= minForeignVoteCount;
}

/** Resolve the configured vote-count threshold for the given media kind. */
export async function getNotabilityThreshold(kind: NotabilityKind): Promise<number> {
  return kind === 'tv'
    ? configHelper.getMinForeignTvVoteCount()
    : configHelper.getMinForeignVoteCount();
}

/**
 * Apply the notability gate to a list right before it's served. Reads the
 * per-kind threshold once. Fails open (returns items unfiltered) on error so a
 * settings hiccup never blanks a shelf.
 */
export async function filterByNotability<T extends { original_language?: string; vote_count?: number }>(
  items: T[],
  kind: NotabilityKind,
  context?: string,
): Promise<T[]> {
  try {
    if (items.length === 0) return items;
    const threshold = await getNotabilityThreshold(kind);
    if (threshold <= 0) return items; // 0 = allow all languages, skip the scan
    const filtered = items.filter(item => passesLanguageNotability(item, threshold));
    const removed = items.length - filtered.length;
    if (removed > 0) {
      logger.info(`🌐 Filtered out ${removed} low-notability foreign ${kind} title(s)${context ? ` from ${context}` : ''}`);
    }
    return filtered;
  } catch (error) {
    logger.error(`Error applying notability filter${context ? ` to ${context}` : ''}:`, error);
    return items;
  }
}

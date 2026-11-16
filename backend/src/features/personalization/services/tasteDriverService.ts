import { TMDB_GENRES } from '../../../shared/utils/tmdbGenres';
import { TasteVector } from '../types';

/**
 * TMDB keeps parallel movie and TV genre namespaces, and `computeGenreScores`
 * merges both into one score map. Left alone, "Action" (28) and "Action &
 * Adventure" (10759) burn two of the three slots on one concept. Fold each TV
 * id onto its movie equivalent so their scores add up under a single label.
 */
const TV_GENRE_ALIASES: Readonly<Record<number, number>> = Object.freeze({
  10759: 28,      // Action & Adventure → Action
  10762: 10751,   // Kids → Family
  10765: 878,     // Sci-Fi & Fantasy → Science Fiction
  10768: 10752,   // War & Politics → War
});

/** Formats rather than genres — they read as nonsense in this sentence. */
const NON_GENRE_IDS: ReadonlySet<number> = new Set([
  10763,  // News
  10764,  // Reality
  10766,  // Soap
  10767,  // Talk
  10770,  // TV Movie
]);

const topGenreIds = (vector: TasteVector, n: number): number[] => {
  const merged = new Map<number, number>();
  for (const [id, score] of vector.genreScores) {
    if (score <= 0 || NON_GENRE_IDS.has(id)) continue;
    const canonical = TV_GENRE_ALIASES[id] ?? id;
    merged.set(canonical, (merged.get(canonical) ?? 0) + score);
  }
  return Array.from(merged.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([id]) => id);
};

class TasteDriverService {
  /**
   * One line answering "why am I seeing these?", rendered inline in the For You
   * profile bar.
   *
   * Returns null whenever there is nothing concrete to point at, so the bar can
   * fall back to its generic label. This deliberately says nothing about how
   * confident the model is or how the signal mix splits across movies and TV:
   * those were separate cards, and both described the system rather than the
   * user's taste. Only the genre line carried information a viewer could act on.
   */
  build(vector: TasteVector): string | null {
    const labels = this.topGenreLabels(vector);
    if (labels.length === 0) return null;
    return `These picks lean ${this.joinList(labels)}.`;
  }

  /**
   * The user's top genres as display labels, strongest first — the chips on
   * the web For You taste hero (PLX-337). Same merge and filtering as
   * `build`, so the chips and the sentence can never disagree. Empty when
   * personalization is off or there are no signals yet.
   */
  topGenreLabels(vector: TasteVector, n = 3): string[] {
    if (!vector.personalizationEnabled || vector.totalSignals === 0) return [];
    // Unmapped ids are dropped rather than rendered as "Genre 123".
    return topGenreIds(vector, n)
      .map(id => TMDB_GENRES[id])
      .filter((label): label is string => Boolean(label));
  }

  private joinList(labels: string[]): string {
    if (labels.length === 1) return labels[0];
    if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
    return `${labels.slice(0, -1).join(', ')}, and ${labels[labels.length - 1]}`;
  }
}

export default new TasteDriverService();

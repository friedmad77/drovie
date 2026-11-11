import { normalizeItems, dedupe } from '../../../../shared/utils/internalApi';

interface CreditCandidate {
  genre_ids?: number[];
  popularity?: number;
  vote_average?: number;
  original_language?: string;
}

export function rankedPersonCreditCandidates(
  credits: unknown,
  excludeTmdbIds: Set<number>,
  limit: number,
): CreditCandidate[] {
  return (dedupe(normalizeItems(credits), excludeTmdbIds) as CreditCandidate[])
    .filter(item => (item.vote_average ?? 0) >= 5 && (item.popularity ?? 0) >= 1)
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
    .slice(0, limit);
}

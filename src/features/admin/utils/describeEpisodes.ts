import type { TVEpisodeRequest } from '../../../shared/types';

/** "S1E1–E3, S2E5" from a list of episodes. */
export function describeEpisodes(episodes: Array<Pick<TVEpisodeRequest, 'seasonNumber' | 'episodeNumber'>>): string {
  const bySeason = new Map<number, number[]>();
  for (const e of episodes) {
    bySeason.set(e.seasonNumber, [...(bySeason.get(e.seasonNumber) ?? []), e.episodeNumber]);
  }
  const parts: string[] = [];
  for (const season of [...bySeason.keys()].sort((a, b) => a - b)) {
    const numbers = [...new Set(bySeason.get(season))].sort((a, b) => a - b);
    const runs: string[] = [];
    let start = numbers[0];
    let prev = numbers[0];
    for (const n of [...numbers.slice(1), Number.NaN]) {
      if (n === prev + 1) { prev = n; continue; }
      runs.push(start === prev ? `E${start}` : `E${start}–E${prev}`);
      start = n;
      prev = n;
    }
    parts.push(`S${season}${runs.join(', ')}`);
  }
  return parts.join(', ');
}

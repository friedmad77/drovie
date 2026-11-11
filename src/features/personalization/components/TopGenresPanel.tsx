import React from 'react';
import { Card } from '../../../shared/components/ui/Card';
import type { ProfileGenreScore } from '../types';

interface Props {
  genres: ProfileGenreScore[];
  availableGenres?: { id: number; name: string }[];
}

const labelFor = (g: ProfileGenreScore, available: { id: number; name: string }[]): string => {
  if (g.genreName) return g.genreName;
  const match = available.find(a => a.id === g.genreId);
  return match?.name ?? `Genre ${g.genreId}`;
};

export const TopGenresPanel: React.FC<Props> = ({ genres, availableGenres = [] }) => {
  if (genres.length === 0) return null;

  const max = Math.max(...genres.map(g => g.score));
  return (
    <Card className="p-6 space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Top Genres</h2>
        <p className="text-gray-400 text-sm mt-1">
          The genres your taps lean into most.
        </p>
      </div>
      <div className="space-y-2.5">
        {genres.map(g => {
          const pct = max > 0 ? Math.round((g.score / max) * 100) : 0;
          return (
            <div key={`${g.mediaType}-${g.genreId}`}>
              <div className="flex items-center justify-between text-sm mb-1">
                <span className="text-white">
                  {labelFor(g, availableGenres)}
                  <span className="text-gray-500 text-xs ml-2 uppercase">
                    {g.mediaType === 'movie' ? 'Movies' : 'TV'}
                  </span>
                </span>
                <span className="text-gray-400 text-xs tabular-nums">
                  {g.score.toFixed(1)}
                </span>
              </div>
              <div className="h-2 bg-white/5 rounded-full overflow-hidden">
                <div
                  className="h-full bg-plex-orange rounded-full transition-all"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
};

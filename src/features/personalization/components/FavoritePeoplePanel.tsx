import React from 'react';
import { Card } from '../../../shared/components/ui/Card';
import { User } from '../../../shared/components/ui/icons';
import { getProfileUrl } from '../../../shared/utils/posterUtils';
import type { ProfilePersonReference } from '../types';
import { appUrl } from '../../../shared/utils/basePath';

interface Props {
  people: ProfilePersonReference[];
}

export const FavoritePeoplePanel: React.FC<Props> = ({ people }) => {
  if (people.length === 0) return null;
  return (
    <Card className="p-6 space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Favorite People</h2>
        <p className="text-gray-400 text-sm mt-1">
          Actors and directors you've liked. Tap to see their work.
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        {people.map(p => {
          const url = getProfileUrl(p.profilePath);
          return (
            <a
              key={p.tmdbId}
              href={appUrl(`person/${p.tmdbId}`)}
              className="group flex items-center gap-3 bg-white/5 hover:bg-white/10 border border-white/10 hover:border-plex-orange/60 rounded-full pr-4 pl-1 py-1 transition-colors"
            >
              <div className="w-10 h-10 rounded-full overflow-hidden bg-white/10 flex items-center justify-center flex-shrink-0">
                {url ? (
                  <img
                    src={url}
                    alt={p.name}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <User className="w-5 h-5 text-gray-500" />
                )}
              </div>
              <div className="text-sm">
                <div className="text-white font-medium leading-tight">{p.name}</div>
                {p.knownForDepartment && (
                  <div className="text-gray-500 text-xs leading-tight">
                    {p.knownForDepartment}
                  </div>
                )}
              </div>
            </a>
          );
        })}
      </div>
    </Card>
  );
};

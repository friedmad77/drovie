import React from 'react';
import { ExternalLinksSplitButton } from '../ui/ExternalLinksSplitButton';

interface DetailLinksProps {
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  imdbId?: string | null;
  title: string;
  seasonNumber?: number;
  /** Streaming providers or TV networks. */
  networks?: Array<{ id: number; name: string; logo_path?: string | null }>;
}

/** External links and network chips, shown under the Extras shelf on desktop detail pages. */
export const DetailLinks: React.FC<DetailLinksProps> = ({ mediaType, tmdbId, imdbId, title, seasonNumber, networks = [] }) => (
  <div className="flex flex-wrap items-center gap-3">
    <ExternalLinksSplitButton
      mediaType={mediaType}
      tmdbId={tmdbId}
      imdbId={imdbId || undefined}
      title={title}
      seasonNumber={seasonNumber}
    />
    {networks.map((network) => (
      <div
        key={network.id}
        className="flex items-center space-x-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5"
      >
        {network.logo_path && (
          <img
            src={`https://image.tmdb.org/t/p/w92${network.logo_path}`}
            alt=""
            className="h-4 w-auto object-contain"
          />
        )}
        <span className="text-sm text-white">{network.name}</span>
      </div>
    ))}
  </div>
);
DetailLinks.displayName = 'DetailLinks';

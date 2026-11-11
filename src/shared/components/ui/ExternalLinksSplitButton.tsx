import React from 'react';
import { SplitButtonDropdown } from './SplitButtonDropdown';
import { TMDBIcon } from './icons';
import { RottenTomatoesIcon } from './RottenTomatoesIcon';

interface ExternalLinksSplitButtonProps {
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  imdbId?: string;
  title: string;
  /** When provided, links point to the season-specific pages */
  seasonNumber?: number;
}

/** M3 Split Button for external media links (TMDB, IMDb, Rotten Tomatoes) */
export const ExternalLinksSplitButton: React.FC<ExternalLinksSplitButtonProps> = ({ mediaType, tmdbId, imdbId, title, seasonNumber }) => {
  const tmdbPath = seasonNumber != null
    ? `https://www.themoviedb.org/${mediaType}/${tmdbId}/season/${seasonNumber}`
    : `https://www.themoviedb.org/${mediaType}/${tmdbId}`;

  const imdbPath = imdbId
    ? seasonNumber != null
      ? `https://www.imdb.com/title/${imdbId}/episodes/?season=${seasonNumber}`
      : `https://www.imdb.com/title/${imdbId}/`
    : undefined;

  const primary = {
    href: tmdbPath,
    label: 'TMDB',
    icon: <TMDBIcon className="h-4 w-4" />,
  };

  const items = [
    ...(imdbPath ? [{
      href: imdbPath,
      label: 'IMDb',
      icon: <span className="inline-flex items-center justify-center bg-[#F5C518] text-black text-[9px] font-black rounded px-1 leading-none py-0.5">IMDb</span>,
    }] : []),
    {
      href: `https://www.rottentomatoes.com/search?search=${encodeURIComponent(title)}`,
      label: 'Rotten Tomatoes',
      icon: <RottenTomatoesIcon score={60} className="w-4 h-4" />,
    },
  ];

  return <SplitButtonDropdown primary={primary} items={items} />;
};

ExternalLinksSplitButton.displayName = 'ExternalLinksSplitButton';

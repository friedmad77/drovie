/**
 * FilmographyEntry
 *
 * Single entry in the filmography timeline.
 * Displays year, thumbnail, title, role, and status badges.
 */

import React from 'react';
import { Movie, TVShow, PersonCredit, PersonDetails } from '../../../shared/types';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { Film, Tv, CheckCircle } from 'lucide-react';
import { getPosterUrl } from '../../../shared/utils/posterUtils';
import { requestStatusLabel } from '../../../shared/utils/requestStatusLabels';

interface FilmographyEntryProps {
  credit: PersonCredit;
  /** @deprecated Year is now shown in sticky header */
  showYear?: boolean;
  /** Whether rendering inside a drawer */
  isInDrawer?: boolean;
  /** Callback for navigation within drawer */
  onNavigate?: (
    type: 'movie' | 'tvshow' | 'season' | 'list' | 'person',
    id: number,
    data?: Movie | TVShow | PersonDetails,
    seasonNumber?: number
  ) => void;
}

/**
 * Get display title from credit
 */
const getCreditTitle = (credit: PersonCredit): string => {
  return credit.media_type === 'tv'
    ? (credit.name || credit.title || 'Unknown')
    : (credit.title || credit.name || 'Unknown');
};

/**
 * Get the role/job description
 */
const getRoleDescription = (credit: PersonCredit): string | null => {
  if (credit.character) {
    return credit.character;
  }
  if (credit.job) {
    return credit.job;
  }
  return null;
};

/**
 * Get department badge styling
 */
const getDepartmentBadgeStyle = (department?: string): string => {
  switch (department?.toLowerCase()) {
    case 'acting':
      return 'bg-blue-500/20 text-blue-400';
    case 'directing':
      return 'bg-orange-500/20 text-orange-400';
    case 'writing':
      return 'bg-purple-500/20 text-purple-400';
    case 'production':
      return 'bg-green-500/20 text-green-400';
    case 'sound':
      return 'bg-pink-500/20 text-pink-400';
    case 'camera':
      return 'bg-cyan-500/20 text-cyan-400';
    default:
      return 'bg-gray-500/20 text-gray-400';
  }
};

export const FilmographyEntry: React.FC<FilmographyEntryProps> = ({
  credit,
  isInDrawer = false,
  onNavigate,
}) => {
  const { navigateToContent } = useDetailsNavigation();

  const handleClick = () => {
    // Convert PersonCredit to Movie or TVShow for navigation
    const type = credit.media_type === 'movie' ? 'movie' : 'tvshow';

    if (credit.media_type === 'movie') {
      const movieData: Movie = {
        id: credit.id,
        title: credit.title || '',
        overview: '',
        poster_path: credit.poster_path,
        release_date: credit.release_date || '',
        vote_average: credit.vote_average || 0,
        genre_ids: [],
      };

      // Use drawer navigation if in drawer, otherwise use standard navigation
      if (isInDrawer && onNavigate) {
        onNavigate(type, credit.id, movieData);
      } else {
        navigateToContent(movieData, 'home');
      }
    } else {
      const tvData: TVShow = {
        id: credit.id,
        name: credit.name || '',
        title: credit.name, // Alias for compatibility
        overview: '',
        poster_path: credit.poster_path,
        first_air_date: credit.first_air_date || '',
        vote_average: credit.vote_average || 0,
        genre_ids: [],
      };

      // Use drawer navigation if in drawer, otherwise use standard navigation
      if (isInDrawer && onNavigate) {
        onNavigate(type, credit.id, tvData);
      } else {
        navigateToContent(tvData, 'home');
      }
    }
  };

  const title = getCreditTitle(credit);
  const role = getRoleDescription(credit);
  const departmentStyle = getDepartmentBadgeStyle(credit.department);

  return (
    <div className="flex items-start gap-3 md:gap-4 py-3">
      {/* Thumbnail */}
      <button
        onClick={handleClick}
        className="flex-shrink-0 w-[65px] md:w-[78px] aspect-[2/3] rounded overflow-hidden bg-gray-800 group relative z-10"
        style={{ position: 'relative', zIndex: 10 }}
      >
        {credit.poster_path ? (
          <img
            src={getPosterUrl(credit.poster_path)}
            alt={title}
            className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-110"
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            {credit.media_type === 'tv' ? (
              <Tv className="w-4 h-4 text-gray-600" />
            ) : (
              <Film className="w-4 h-4 text-gray-600" />
            )}
          </div>
        )}
      </button>

      {/* Content */}
      <div className="flex-1 min-w-0">
        {/* Title */}
        <button
          onClick={handleClick}
          className="text-white font-medium hover:text-orange-400 transition-colors text-left line-clamp-1"
        >
          {title}
        </button>

        {/* Role/Job and episode count */}
        <div className="flex items-center gap-1.5 mt-0.5">
          {role && (
            <span className="text-gray-400 text-sm line-clamp-1">
              {credit.department === 'Acting' ? `as ${role}` : role}
            </span>
          )}
          {/* Episode count for TV shows */}
          {credit.media_type === 'tv' && credit.episode_count && (
            <span className="text-gray-500 text-sm whitespace-nowrap">
              ({credit.episode_count} {credit.episode_count === 1 ? 'ep' : 'eps'})
            </span>
          )}
        </div>

        {/* Badges row */}
        <div className="flex items-center gap-2 mt-1.5 flex-wrap">
          {/* Department badge */}
          {credit.department && credit.department !== 'Acting' && (
            <span className={`text-xs px-2 py-0.5 rounded ${departmentStyle}`}>
              {credit.department}
            </span>
          )}

          {/* Plex availability badge */}
          {credit.is_available_on_plex && (
            <span className="flex items-center gap-1 text-xs px-2 py-0.5 rounded bg-green-500/20 text-green-400">
              <CheckCircle className="w-3 h-3" />
              On Plex
            </span>
          )}

          {/* Request status badge */}
          {credit.request_status && (
            <span
              className={`text-xs px-2 py-0.5 rounded ${
                credit.request_status === 'ready'
                  ? 'bg-green-600 text-white font-semibold'
                  : credit.request_status === 'available'
                  ? 'bg-green-500/20 text-green-400'
                  : credit.request_status === 'wanted'
                  ? 'bg-yellow-500/20 text-yellow-400'
                  : credit.request_status === 'acquiring'
                  ? 'bg-blue-500/20 text-blue-400'
                  : 'bg-gray-500/20 text-gray-400'
              }`}
            >
              {credit.request_status === 'ready'
                ? 'Ready to download'
                : requestStatusLabel(
                    credit.request_status,
                    credit.request_status.charAt(0).toUpperCase() + credit.request_status.slice(1)
                  )}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

FilmographyEntry.displayName = 'FilmographyEntry';

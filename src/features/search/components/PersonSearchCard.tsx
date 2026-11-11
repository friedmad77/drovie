/**
 * PersonSearchCard
 *
 * Displays a person in search results with their profile photo, name,
 * department badge, and a preview of their notable works.
 *
 * Follows the same card patterns as MovieCard/TVShowCard for visual consistency.
 */

import React from 'react';
import { User } from 'lucide-react';
import { PersonSearchResult } from '../../../shared/types';

interface PersonSearchCardProps {
  person: PersonSearchResult;
  onClick?: () => void;
}

/**
 * Get department display badge color classes.
 * Extracted from PersonHero for reuse.
 */
const getDepartmentColor = (department?: string): string => {
  switch (department?.toLowerCase()) {
    case 'acting':
      return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
    case 'directing':
      return 'bg-orange-500/20 text-orange-400 border-orange-500/30';
    case 'writing':
      return 'bg-purple-500/20 text-purple-400 border-purple-500/30';
    case 'production':
      return 'bg-green-500/20 text-green-400 border-green-500/30';
    case 'crew':
      return 'bg-gray-500/20 text-gray-400 border-gray-500/30';
    case 'sound':
      return 'bg-pink-500/20 text-pink-400 border-pink-500/30';
    case 'camera':
      return 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30';
    default:
      return 'bg-gray-500/20 text-gray-400 border-gray-500/30';
  }
};

/**
 * Format the "Known For" preview text from person credits.
 * Shows up to 2 titles, comma-separated.
 */
const formatKnownFor = (knownFor: PersonSearchResult['known_for']): string | null => {
  if (!knownFor || knownFor.length === 0) return null;

  const titles = knownFor
    .slice(0, 2)
    .map((credit) => credit.title || credit.name)
    .filter(Boolean);

  return titles.length > 0 ? titles.join(', ') : null;
};

export const PersonSearchCard: React.FC<PersonSearchCardProps> = ({
  person,
  onClick,
}) => {
  const departmentColor = getDepartmentColor(person.known_for_department);
  const knownForText = formatKnownFor(person.known_for);

  // Backend already provides full TMDB URL for profile_path
  // e.g., "https://image.tmdb.org/t/p/w185/xndWFsBlClOJFRdhSt4NBwiPq2o.jpg"
  const profileImageUrl = person.profile_path;

  return (
    <div className="group flex flex-col">
      {/* Profile image as main card container */}
      <div
        className="card-hover-effect cursor-pointer"
        onClick={onClick}
      >
        <div className="aspect-[2/3] relative overflow-hidden">
          {profileImageUrl ? (
            <img
              src={profileImageUrl}
              alt={person.name}
              loading="lazy"
              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
          ) : (
            /* Fallback: gradient background with silhouette icon */
            <div className="w-full h-full bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center">
              <User className="w-16 h-16 text-gray-600" />
            </div>
          )}

          {/* Department badge - top right */}
          {person.known_for_department && (
            <div className="absolute top-2 right-2 z-[5]">
              <span
                className={`px-2 py-0.5 rounded-full text-xs font-medium border ${departmentColor}`}
              >
                {person.known_for_department}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Person details outside the card */}
      <div className="pt-2 space-y-1 cursor-pointer" onClick={onClick}>
        <h3
          className="text-white font-bold text-sm leading-tight tracking-wide truncate"
          title={person.name}
        >
          {person.name}
        </h3>
        {knownForText && (
          <p
            className="text-xs text-gray-400 truncate"
            title={knownForText}
          >
            {knownForText}
          </p>
        )}
      </div>
    </div>
  );
};

PersonSearchCard.displayName = 'PersonSearchCard';

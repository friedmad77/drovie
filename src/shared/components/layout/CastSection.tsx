import React from 'react';
import { CastMember } from '../../../shared/types';
import { Users } from '../ui/icons';
import { FadeInImage } from '../ui/FadeInImage';
import { useDetailsNavigation } from '../../hooks/useDetailsNavigation';
import { PersonThumbs } from '../../../features/personalization/components/PersonThumbs';
import { appUrl } from '../../utils/basePath';

interface CastSectionProps {
  cast: CastMember[];
  maxVisible?: number;
  title?: string;
}

export const CastSection: React.FC<CastSectionProps> = ({
  cast,
  maxVisible = 20,
  title = 'Cast',
}) => {
  const { navigateToPerson } = useDetailsNavigation();

  // Only show the first maxVisible cast members
  const visibleCast = cast.slice(0, maxVisible);

  if (!cast || cast.length === 0) {
    return null;
  }

  const handlePersonClick = (member: CastMember) => {
    // Navigate to the person's details page
    navigateToPerson({
      person: member,
      context: 'home',
    });
  };

  const getProfileImageUrl = (profilePath: string | null): string => {
    if (!profilePath) {
      return appUrl('static/images/placeholders/placeholder-person.svg');
    }
    return `https://image.tmdb.org/t/p/w185${profilePath}`;
  };

  return (
    <div className="w-full">
      <div className="flex items-center space-x-3 mb-4">
        <div className="flex items-center space-x-2">
          <Users className="h-6 w-6 text-plex-orange" />
          <h2 className="text-2xl font-bold text-white">{title}</h2>
        </div>
        <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
      </div>
      
      <div className="flex overflow-x-auto scrollbar-hide space-x-4 pb-0">
        {visibleCast.map((member) => (
          <div
            key={member.id}
            className="flex-shrink-0 w-32 group cursor-pointer"
            onClick={() => handlePersonClick(member)}
          >
            <div className="relative mb-2">
              <FadeInImage
                src={getProfileImageUrl(member.profile_path)}
                alt={member.name}
                className="w-full h-48 object-cover rounded-full border-2 border-transparent transition-all duration-200 [@media(hover:hover)_and_(pointer:fine)]:group-hover:border-plex-orange"
                fallbackSrc={appUrl('static/images/placeholders/placeholder-person.svg')}
              />
              <div className="absolute inset-0 rounded-full bg-black bg-opacity-0 transition-all duration-200 [@media(hover:hover)_and_(pointer:fine)]:group-hover:bg-opacity-20" />
              {/* CardThumbs is `relative` itself, which beats `absolute` in the stylesheet,
                  so position a wrapper instead or the thumbs stretch the photo box. */}
              <div className="absolute bottom-[9px] left-1/2 -translate-x-1/2">
                <PersonThumbs personId={member.id} />
              </div>
            </div>
            
            <div className="text-center space-y-0.5">
              <h3 className="text-white font-semibold text-sm leading-tight">
                {member.name}
              </h3>
              <p className="text-gray-400 text-xs leading-tight">
                {member.character}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
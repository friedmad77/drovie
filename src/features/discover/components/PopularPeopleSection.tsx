import { useState, useEffect, useCallback, useImperativeHandle, forwardRef } from 'react';
import { Users, RefreshCw } from '../../../shared/components/ui/icons';
import api from '../../../shared/utils/apiClient';
import { FadeInImage } from '../../../shared/components/ui/FadeInImage';
import { Person } from '../../../shared/types';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { PersonThumbs } from '../../personalization/components/PersonThumbs';
import { appUrl } from '../../../shared/utils/basePath';

interface PopularPeopleSectionProps {
  title?: string;
}

export interface PopularPeopleSectionRef {
  refresh: () => Promise<void>;
}

export const PopularPeopleSection = forwardRef<PopularPeopleSectionRef, PopularPeopleSectionProps>(
  ({ title = 'Popular People' }, ref) => {
    const [people, setPeople] = useState<Person[]>([]);
    const [loading, setLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const { navigateToPerson } = useDetailsNavigation();

    const fetchPopularPeople = useCallback(async (bypassCache = false) => {
      // Track which flag was set for this specific request to avoid race conditions
      const wasRefreshing = bypassCache;
      const wasLoading = !bypassCache;

      if (bypassCache) {
        setIsRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const results = await api.getPopularPeople(bypassCache);
        setPeople(results);
      } catch (err) {
        console.error('Error fetching popular people:', err);
        setError(err instanceof Error ? err.message : 'Failed to load popular people');
      } finally {
        // Only reset the flag that was set for this specific request
        if (wasLoading) {
          setLoading(false);
        }
        if (wasRefreshing) {
          setIsRefreshing(false);
        }
      }
    }, []);

    // Local refresh handler for inline button
    const handleRefresh = useCallback(() => {
      fetchPopularPeople(true);
    }, [fetchPopularPeople]);

    useImperativeHandle(ref, () => ({
      refresh: () => fetchPopularPeople(true)
    }));

    useEffect(() => {
      fetchPopularPeople();
    }, [fetchPopularPeople]);

    const getProfileImageUrl = (profilePath: string | null): string => {
      if (!profilePath) {
        return appUrl('static/images/placeholders/placeholder-person.svg');
      }
      return `https://image.tmdb.org/t/p/w185${profilePath}`;
    };

    if (loading) {
      return (
        <div className="w-full shelf-section">
          <div className="shelf-sticky-header flex items-center space-x-2 sm:space-x-3">
            <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
              <Users className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
              <h2 className="text-base sm:text-2xl font-bold text-white truncate">{title}</h2>
              <button
                onClick={handleRefresh}
                disabled={isRefreshing}
                className="ml-1 sm:ml-2 p-1 sm:p-1.5 rounded-lg bg-plex-gray/50 hover:bg-plex-gray/70 transition-colors disabled:opacity-50 flex-shrink-0"
                title="Refresh"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 sm:h-4 sm:w-4 text-plex-orange ${isRefreshing ? 'animate-spin' : ''}`}
                />
              </button>
            </div>
            <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
          </div>
          <div className="flex space-x-4 overflow-hidden">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="flex-shrink-0 w-32 animate-pulse">
                <div className="w-32 h-48 bg-plex-gray rounded-full" />
                <div className="mt-3 space-y-2">
                  <div className="h-3 bg-plex-gray rounded w-24 mx-auto" />
                  <div className="h-3 bg-plex-gray rounded w-16 mx-auto" />
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (error) {
      return (
        <div className="w-full shelf-section">
          <div className="shelf-sticky-header flex items-center space-x-2 sm:space-x-3">
            <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
              <Users className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
              <h2 className="text-base sm:text-2xl font-bold text-white truncate">{title}</h2>
              <button
                onClick={handleRefresh}
                disabled={isRefreshing}
                className="ml-1 sm:ml-2 p-1 sm:p-1.5 rounded-lg bg-plex-gray/50 hover:bg-plex-gray/70 transition-colors disabled:opacity-50 flex-shrink-0"
                title="Refresh"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 sm:h-4 sm:w-4 text-plex-orange ${isRefreshing ? 'animate-spin' : ''}`}
                />
              </button>
            </div>
            <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
          </div>
          <div className="text-gray-400 text-sm">{error}</div>
        </div>
      );
    }

    if (!people || people.length === 0) {
      return null;
    }

    return (
      <div className="w-full shelf-section">
        <div className="shelf-sticky-header flex items-center space-x-2 sm:space-x-3">
          <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
            <Users className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
            <h2 className="text-base sm:text-2xl font-bold text-white truncate">{title}</h2>
            <button
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="ml-1 sm:ml-2 p-1 sm:p-1.5 rounded-lg bg-plex-gray/50 hover:bg-plex-gray/70 transition-colors disabled:opacity-50 flex-shrink-0"
              title="Refresh"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 sm:h-4 sm:w-4 text-plex-orange ${isRefreshing ? 'animate-spin' : ''}`}
              />
            </button>
          </div>
          <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
        </div>

        <div className="flex overflow-x-auto scrollbar-hide space-x-4 pb-0">
          {people.map((person) => (
            <div
              key={person.id}
              className="flex-shrink-0 w-32 group cursor-pointer"
              onClick={() => navigateToPerson({ person, context: 'discover' })}
            >
              <div className="relative mb-2">
                <FadeInImage
                  src={getProfileImageUrl(person.profile_path)}
                  alt={person.name}
                  className="w-full h-48 object-cover rounded-full border-2 border-transparent transition-all duration-200 [@media(hover:hover)_and_(pointer:fine)]:group-hover:border-plex-orange"
                  fallbackSrc={appUrl('static/images/placeholders/placeholder-person.svg')}
                />
                <div className="absolute inset-0 rounded-full bg-black bg-opacity-0 transition-all duration-200 [@media(hover:hover)_and_(pointer:fine)]:group-hover:bg-opacity-20" />
                {/* CardThumbs is `relative` itself, which beats `absolute` in the stylesheet,
                    so position a wrapper instead or the thumbs stretch the photo box. */}
                <div className="absolute bottom-[9px] left-1/2 -translate-x-1/2">
                  <PersonThumbs personId={person.id} />
                </div>
              </div>

              <div className="text-center space-y-0.5">
                <h3 className="text-white font-semibold text-sm leading-tight">
                  {person.name}
                </h3>
                <p className="text-gray-400 text-xs leading-tight">
                  {person.known_for_department || '—'}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }
);


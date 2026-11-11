import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../utils/api';
import { Card } from './ui/Card';
import { List, Star, Calendar, Film } from './ui/icons';
import { useDetailsNavigation } from '../hooks/useDetailsNavigation';
import { CuratedList, CuratedListSampleItem } from '../types';

interface FeaturedList extends CuratedList {
  position: number;
}

interface FeaturedInListsProps {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
}

const categoryIcons: Record<string, React.ComponentType<{ className?: string }>> = {
  'awards': Star,
  'decades': Calendar,
  'festivals': Film,
  'collections': List,
  'streaming': Film,
  'trending': Star,
};

const categoryColors: Record<string, string> = {
  'awards': 'bg-yellow-600/20 border-yellow-600/30 text-yellow-400',
  'decades': 'bg-blue-600/20 border-blue-600/30 text-blue-400',
  'festivals': 'bg-purple-600/20 border-purple-600/30 text-purple-400',
  'collections': 'bg-green-600/20 border-green-600/30 text-green-400',
  'streaming': 'bg-red-600/20 border-red-600/30 text-red-400',
  'trending': 'bg-orange-600/20 border-orange-600/30 text-orange-400',
};

export const FeaturedInLists: React.FC<FeaturedInListsProps> = ({ tmdbId, mediaType }) => {
  const [lists, setLists] = useState<FeaturedList[]>([]);
  const [loading, setLoading] = useState(true);
  const [posterPaths, setPosterPaths] = useState<Record<number, string>>({});
  const { navigateToList, isDesktop } = useDetailsNavigation();

  useEffect(() => {
    const fetchLists = async () => {
      try {
        setLoading(true);
        const data = await api.getListsByMedia(tmdbId, mediaType);
        setLists(data.lists || []);
      } catch (err) {
        console.error('Error fetching featured lists:', err);
        setLists([]);
      } finally {
        setLoading(false);
      }
    };

    if (tmdbId) {
      fetchLists();
    }
  }, [tmdbId, mediaType]);

  // Fetch poster paths for list backgrounds
  const fetchPosterPaths = useCallback(async () => {
    try {
      const newPosterPaths: Record<number, string> = {};
      const itemsToFetch: Array<{ listId: number; item: CuratedListSampleItem }> = [];

      lists.forEach(list => {
        if (list.sample_items && list.sample_items.length > 0) {
          const firstItem = list.sample_items[0] as CuratedListSampleItem;
          if (firstItem) {
            itemsToFetch.push({ listId: list.id, item: firstItem });
          }
        }
      });

      await Promise.all(
        itemsToFetch.map(async ({ listId, item }) => {
          try {
            const data = item.media_type === 'tv'
              ? await api.getTVShow(item.tmdb_id)
              : await api.getMovie(item.tmdb_id);

            if (data.poster_path) {
              newPosterPaths[listId] = `https://image.tmdb.org/t/p/w500${data.poster_path}`;
            }
          } catch (error) {
            console.error(`Failed to fetch poster for ${item.media_type} ${item.tmdb_id}:`, error);
          }
        })
      );

      setPosterPaths(newPosterPaths);
    } catch (error) {
      console.error('Failed to fetch poster paths:', error);
    }
  }, [lists]);

  useEffect(() => {
    if (lists.length > 0) {
      fetchPosterPaths();
    }
  }, [lists, fetchPosterPaths]);

  // Handle card click - navigate to list page (uses drawer on mobile)
  const handleCardClick = (list: FeaturedList) => {
    navigateToList({ list, context: 'discover' });
  };

  // Don't render if no lists found
  if (!loading && lists.length === 0) {
    return null;
  }

  // Loading skeleton
  if (loading) {
    return (
      <div className="mb-8">
        <div className="flex items-center space-x-2 sm:space-x-3 mb-4 sm:mb-6">
          <div className="flex items-center space-x-2 sm:space-x-3 min-w-0">
            <List className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
            <h2 className="text-base sm:text-2xl font-bold text-white truncate">
              Featured In Lists
            </h2>
          </div>
          <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
        </div>
        <div className="flex gap-4 overflow-x-auto scrollbar-hide pb-2 pr-4">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="animate-pulse flex-shrink-0 w-72 h-[200px] bg-plex-gray rounded-lg"></div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mb-8">
      {/* Section Header */}
      <div className="flex items-center space-x-2 sm:space-x-3 mb-4 sm:mb-6">
        <div className="flex items-center space-x-2 sm:space-x-3 min-w-0">
          <List className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
          <h2 className="text-base sm:text-2xl font-bold text-white truncate">
            Featured In Lists
          </h2>
        </div>
        <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
      </div>

      {/* Horizontal Scrolling List Cards */}
      <div className="flex gap-4 overflow-x-auto scrollbar-hide pb-4 pt-2 px-1 pr-4">
        {lists.map((list) => {
          const IconComponent = categoryIcons[list.category] || List;
          const categoryColorClass = categoryColors[list.category] || 'bg-gray-600/20 border-gray-600/30 text-gray-400';
          const posterUrl = posterPaths[list.id];

          // Parallax mouse handlers (desktop only)
          const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
            if (!isDesktop) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const mouseX = e.clientX - rect.left - rect.width / 2;
            const mouseY = e.clientY - rect.top - rect.height / 2;
            const rotateX = (mouseY / rect.height) * -15;
            const rotateY = (mouseX / rect.width) * 15;

            const card = e.currentTarget;
            const backgroundEl = card.querySelector('.parallax-background') as HTMLElement;
            const contentEl = card.querySelector('.parallax-content') as HTMLElement;

            if (backgroundEl) {
              backgroundEl.style.transform = `scale(1.1) translateX(${-mouseX * 0.05}px) translateY(${-mouseY * 0.05}px)`;
            }

            if (contentEl) {
              contentEl.style.transform = `perspective(1000px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) translateZ(30px)`;
            }
          };

          const handleMouseLeave = (e: React.MouseEvent<HTMLDivElement>) => {
            const card = e.currentTarget;
            const backgroundEl = card.querySelector('.parallax-background') as HTMLElement;
            const contentEl = card.querySelector('.parallax-content') as HTMLElement;

            if (backgroundEl) {
              backgroundEl.style.transform = 'scale(1.05) translateX(0) translateY(0)';
            }

            if (contentEl) {
              contentEl.style.transform = 'perspective(1000px) rotateX(0deg) rotateY(0deg) translateZ(0px)';
            }
          };

          return (
            <div key={list.id} className="flex-shrink-0 w-72">
              <div
                className="h-full cursor-pointer"
                onMouseMove={handleMouseMove}
                onMouseLeave={handleMouseLeave}
                onClick={() => handleCardClick(list)}
                style={{ transformStyle: 'preserve-3d' }}
              >
                <Card className="h-full min-h-[200px] hover:border-plex-orange/50 transition-all duration-300 group relative overflow-hidden transform-gpu hover:scale-105 flex flex-col">
                  {/* Poster Background */}
                  {posterUrl && (
                    <div
                      className="parallax-background absolute inset-0 bg-cover bg-top bg-no-repeat opacity-20 group-hover:opacity-30 transition-all duration-300 ease-out"
                      style={{
                        backgroundImage: `url(${posterUrl})`,
                        transform: 'scale(1.05)',
                        willChange: 'transform'
                      }}
                    />
                  )}

                  {/* Dark overlay for text readability */}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/20 to-black/5" />

                  {/* Content */}
                  <div className="parallax-content relative z-10 p-6 transition-transform duration-300 ease-out flex flex-col h-full" style={{ willChange: 'transform' }}>
                    <div className="flex items-start justify-between mb-3">
                      <div className={`p-2 rounded-lg ${categoryColorClass} group-hover:scale-110 transition-transform duration-200 backdrop-blur-sm`}>
                        <IconComponent className="w-5 h-5" />
                      </div>
                      <div className="bg-black/60 backdrop-blur-sm px-2 py-1 rounded text-xs text-gray-300">
                        {list.media_type === 'tv'
                          ? `${list.tv_count || 0} TV shows`
                          : list.media_type === 'mixed'
                            ? `${list.movie_count || 0} movies, ${list.tv_count || 0} shows`
                            : `${list.movie_count || 0} movies`
                        }
                      </div>
                    </div>

                    <div className="flex-grow">
                      <h3 className="text-lg font-semibold text-white mb-2 group-hover:text-plex-orange transition-colors duration-200 drop-shadow-lg line-clamp-2">
                        {list.name}
                      </h3>

                      {list.description && (
                        <p className="text-sm text-gray-200 line-clamp-2 drop-shadow-md">
                          {list.description}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-end text-xs mt-4">
                      <span className="opacity-0 group-hover:opacity-100 transition-opacity duration-200 text-plex-orange font-medium">
                        Browse →
                      </span>
                    </div>
                  </div>
                </Card>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

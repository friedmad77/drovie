import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../shared/utils/api';
import { Card } from '../../../shared/components/ui/Card';
import { ChevronRight, List, Trophy, Calendar, Film } from '../../../shared/components/ui/icons';
import { DevelopmentBadge } from '../../../shared/components/ui/DevelopmentBadge';
import { useSectionDetection } from '../../../shared/hooks/useSectionDetection';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { useUI } from '../../../shared/contexts/UIContext';
import { CuratedList as CuratedListType } from '../../../shared/types';

interface CuratedList {
  id: number;
  name: string;
  description: string;
  category: string;
  media_type?: 'movie' | 'tv' | 'mixed';
  movie_count: number;
  tv_count?: number;
  item_count?: number;
  last_synced: string | null;
  is_active: boolean;
  sort_order: number;
  sample_tmdb_ids?: number[];
  sample_items?: Array<{ tmdb_id: number; media_type: string }>;
}

interface CuratedListsPromoProps {
  title?: string;
}

const categoryIcons: Record<string, React.ComponentType<{ className?: string }>> = {
  'awards': Trophy,
  'decades': Calendar,
  'festivals': Film,
  'collections': List,
};

const categoryColors: Record<string, string> = {
  'awards': 'bg-yellow-600/20 border-yellow-600/30 text-yellow-400',
  'decades': 'bg-blue-600/20 border-blue-600/30 text-blue-400',
  'festivals': 'bg-purple-600/20 border-purple-600/30 text-purple-400',
  'collections': 'bg-green-600/20 border-green-600/30 text-green-400',
};

export const CuratedListsPromo: React.FC<CuratedListsPromoProps> = ({ title = 'Curated Collections' }) => {
  const { navigateToList } = useDetailsNavigation();
  const { isMobile, isTablet } = useViewportDetection();
  const { modals: { openCollectionsDrawer } } = useUI();
  const [lists, setLists] = useState<CuratedList[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [posterPaths, setPosterPaths] = useState<Record<number, string>>({});
  const { sectionRef } = useSectionDetection('curated-lists-promo');
  const isMobileOrTablet = isMobile || isTablet;

  useEffect(() => {
    fetchLists();
  }, []);

  const fetchLists = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await api.getLists();
      // Only show first 15 lists for promo section
      setLists((data || []).slice(0, 15));
    } catch (err) {
      console.error('Failed to fetch curated lists:', err);
      setError('Failed to load curated lists.');
    } finally {
      setLoading(false);
    }
  };

  const fetchPosterPaths = useCallback(async () => {
    try {
      const newPosterPaths: Record<number, string> = {};

      const itemsToFetch: Array<{ tmdb_id: number; media_type: string }> = [];

      lists.forEach(list => {
        if (list.sample_items && list.sample_items.length > 0) {
          const firstItem = list.sample_items[0];
          if (firstItem) {
            itemsToFetch.push(firstItem);
          }
        } else if (list.sample_tmdb_ids && list.sample_tmdb_ids.length > 0) {
          itemsToFetch.push({
            tmdb_id: list.sample_tmdb_ids[0],
            media_type: 'movie'
          });
        }
      });

      await Promise.all(
        itemsToFetch.map(async (item) => {
          try {
            const data = item.media_type === 'tv'
              ? await api.getTVShow(item.tmdb_id)
              : await api.getMovie(item.tmdb_id);

            if (data.poster_path) {
              newPosterPaths[item.tmdb_id] = data.poster_path;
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

  const headerTitleElement = isMobileOrTablet ? (
    <button onClick={openCollectionsDrawer} className="group min-w-0 inline-flex items-center">
      <h2 className="text-base sm:text-2xl font-bold text-white truncate group-hover:underline decoration-2 underline-offset-4 transition-all">{title}</h2>
      <ChevronRight className="h-4 w-4 sm:h-5 sm:w-5 text-white/70 ml-1 flex-shrink-0 transition-all duration-200 group-hover:text-white group-hover:translate-x-0.5" />
    </button>
  ) : (
    <Link to="/list" className="group min-w-0 inline-flex items-center">
      <h2 className="text-base sm:text-2xl font-bold text-white truncate group-hover:underline decoration-2 underline-offset-4 transition-all">{title}</h2>
      <ChevronRight className="h-4 w-4 sm:h-5 sm:w-5 text-white/70 ml-1 flex-shrink-0 transition-all duration-200 group-hover:text-white group-hover:translate-x-0.5" />
    </Link>
  );

  if (loading) {
    return (
      <div ref={sectionRef} className="mb-8">
        <div className="flex items-center space-x-2 sm:space-x-3 mb-4 sm:mb-6">
          <div className="flex items-center space-x-2 sm:space-x-3 min-w-0">
            <List className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
            {headerTitleElement}
            <DevelopmentBadge sectionId="curated-lists-promo" />
          </div>
          <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
        </div>

        <div className="flex gap-4 overflow-x-auto scrollbar-hide pb-2">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="animate-pulse flex-shrink-0 w-72 h-48 bg-plex-gray rounded-lg"></div>
          ))}
        </div>
      </div>
    );
  }

  if (error || lists.length === 0) {
    return null; // Don't show section if there's an error or no lists
  }

  return (
    <div ref={sectionRef} className="mb-8">
      {/* Section Header */}
      <div className="flex items-center space-x-2 sm:space-x-3 mb-4 sm:mb-6">
        <div className="flex items-center space-x-2 sm:space-x-3 min-w-0">
          <List className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
          {headerTitleElement}
          <DevelopmentBadge sectionId="curated-lists-promo" />
        </div>
        <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
      </div>

      {/* Horizontal Scrolling List Cards */}
      <div className="flex gap-4 overflow-x-auto scrollbar-hide pb-4 pt-3 px-2">
        {lists.map((list) => {
          let firstTmdbId = null;
          if (list.sample_items && list.sample_items.length > 0) {
            firstTmdbId = list.sample_items[0].tmdb_id;
          } else if (list.sample_tmdb_ids && list.sample_tmdb_ids.length > 0) {
            firstTmdbId = list.sample_tmdb_ids[0];
          }
          const posterPath = firstTmdbId ? posterPaths[firstTmdbId] : null;
          const posterUrl = posterPath ? (posterPath.startsWith('http') ? posterPath : `https://image.tmdb.org/t/p/w500${posterPath}`) : null;

          const IconComponent = categoryIcons[list.category] || List;
          const categoryColorClass = categoryColors[list.category] || 'bg-gray-600/20 border-gray-600/30 text-gray-400';

          const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const centerX = rect.left + rect.width / 2;
            const centerY = rect.top + rect.height / 2;
            const mouseX = e.clientX - centerX;
            const mouseY = e.clientY - centerY;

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
                className="h-full"
                onMouseMove={handleMouseMove}
                onMouseLeave={handleMouseLeave}
                style={{ transformStyle: 'preserve-3d' }}
              >
                <button
                  onClick={() => navigateToList({
                    list: {
                      id: list.id,
                      name: list.name,
                      description: list.description || '',
                      category: list.category,
                      media_type: list.media_type || 'movie',
                      movie_count: list.movie_count,
                      tv_count: list.tv_count || 0,
                      item_count: list.item_count || 0,
                      is_pinned: false,
                    } as CuratedListType,
                    context: 'discover',
                  })}
                  className="block h-full w-full text-left"
                >
                  <Card className="h-full min-h-[200px] hover:border-plex-orange/50 transition-all duration-300 cursor-pointer group relative overflow-hidden transform-gpu hover:scale-105 flex flex-col">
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
                        {(list.item_count || list.movie_count || list.tv_count) ? (
                          <div className="bg-black/60 backdrop-blur-sm px-2 py-1 rounded text-xs text-gray-300">
                            {list.media_type === 'tv'
                              ? `${list.tv_count || 0} TV shows`
                              : list.media_type === 'mixed'
                                ? `${list.movie_count || 0} movies, ${list.tv_count || 0} shows`
                                : `${list.movie_count || 0} movies`
                            }
                          </div>
                        ) : null}
                      </div>

                      <div className="flex-grow">
                        <h3 className="text-lg font-semibold text-white mb-2 group-hover:text-plex-orange transition-colors duration-200 drop-shadow-lg">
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
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../../../shared/utils/api';
import { Card } from '../../../shared/components/ui/Card';
import { List, Trophy, Calendar, Film, PinFilled } from '../../../shared/components/ui/icons';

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
  is_pinned?: boolean;
  sort_order: number;
  sample_tmdb_ids?: number[];
  sample_items?: Array<{ tmdb_id: number; media_type: string }>;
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

interface BrowseListsContentProps {
  onListClick: (list: CuratedList) => void;
  compact?: boolean;
  scrollContainerRef?: React.RefObject<HTMLDivElement | null>;
}

export const BrowseListsContent: React.FC<BrowseListsContentProps> = ({ onListClick, scrollContainerRef }) => {
  const [lists, setLists] = useState<CuratedList[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [groupedLists, setGroupedLists] = useState<Record<string, CuratedList[]>>({});
  const [posterPaths, setPosterPaths] = useState<Record<number, string>>({});

  useEffect(() => {
    fetchLists();
  }, []);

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
          } catch (err) {
            console.error(`Failed to fetch poster for ${item.media_type} ${item.tmdb_id}:`, err);
          }
        })
      );

      setPosterPaths(newPosterPaths);
    } catch (err) {
      console.error('Failed to fetch poster paths:', err);
    }
  }, [lists]);

  useEffect(() => {
    if (lists.length > 0) {
      fetchPosterPaths();
    }
  }, [lists, fetchPosterPaths]);

  useEffect(() => {
    const grouped = lists.reduce((acc, list) => {
      const category = list.category || 'other';
      if (!acc[category]) {
        acc[category] = [];
      }
      acc[category].push(list);
      return acc;
    }, {} as Record<string, CuratedList[]>);

    Object.keys(grouped).forEach(category => {
      grouped[category].sort((a, b) => a.name.localeCompare(b.name));
    });

    const sorted = Object.keys(grouped).sort((a, b) =>
      getCategoryTitle(a).localeCompare(getCategoryTitle(b))
    ).reduce((acc, key) => {
      acc[key] = grouped[key];
      return acc;
    }, {} as Record<string, CuratedList[]>);

    setGroupedLists(sorted);
  }, [lists]);

  const fetchLists = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await api.getLists();
      setLists(data || []);
    } catch (err) {
      console.error('Failed to fetch curated lists:', err);
      setError('Failed to load curated lists. Please try again later.');
    } finally {
      setLoading(false);
    }
  };

  // Scroll-based parallax for card background images
  const contentRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number>(0);

  useEffect(() => {
    const container = scrollContainerRef?.current;
    if (!container) return;

    const updateParallax = () => {
      const cards = contentRef.current?.querySelectorAll('[data-parallax-bg]');
      if (!cards) return;

      const containerRect = container.getBoundingClientRect();
      const containerCenter = containerRect.top + containerRect.height / 2;

      cards.forEach((bg) => {
        const card = bg.parentElement;
        if (!card) return;
        const cardRect = card.getBoundingClientRect();
        const cardCenter = cardRect.top + cardRect.height / 2;
        const offset = (cardCenter - containerCenter) / containerRect.height;
        (bg as HTMLElement).style.transform = `scale(1.25) translateY(${offset * -40}px)`;
      });
    };

    const onScroll = () => {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(updateParallax);
    };

    container.addEventListener('scroll', onScroll, { passive: true });
    // Run once on mount
    requestAnimationFrame(updateParallax);

    return () => {
      container.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(rafRef.current);
    };
  }, [scrollContainerRef, groupedLists]);

  const getCategoryTitle = (category: string): string => {
    switch (category) {
      case 'awards': return 'Award Winners';
      case 'decades': return 'By Decade';
      case 'festivals': return 'Film Festivals';
      case 'collections': return 'Collections';
      default: return 'Other Lists';
    }
  };

  const formatLastSynced = (dateString: string | null): string => {
    if (!dateString) return 'Never synced';
    const date = new Date(dateString);
    const now = new Date();
    const diffInHours = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60));

    if (diffInHours < 1) return 'Just synced';
    if (diffInHours < 24) return `${diffInHours} hours ago`;
    const diffInDays = Math.floor(diffInHours / 24);
    if (diffInDays === 1) return '1 day ago';
    if (diffInDays < 7) return `${diffInDays} days ago`;
    return date.toLocaleDateString();
  };

  if (loading) {
    return (
      <div className="px-4 pb-8">
        <div className="animate-pulse">
          <div className="grid grid-cols-1 gap-4">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="h-36 bg-plex-gray rounded-lg"></div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="px-4 pb-8">
        <div className="text-center py-16">
          <div className="bg-red-900/20 border border-red-700/30 rounded-lg p-6">
            <p className="text-red-400 mb-4">{error}</p>
            <button
              onClick={fetchLists}
              className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm"
            >
              Try Again
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (lists.length === 0) {
    return (
      <div className="px-4 pb-8">
        <div className="text-center py-8">
          <div className="bg-plex-gray/20 border border-plex-gray/30 rounded-lg p-6">
            <List className="w-12 h-12 text-gray-400 mx-auto mb-4" />
            <p className="text-gray-300 mb-2">No collections available</p>
            <p className="text-sm text-gray-400">
              Collections may be disabled or not yet synced. Check back later!
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={contentRef} className="px-4 pb-8">
      {Object.keys(groupedLists).map((category) => {
        const categoryLists = groupedLists[category];
        if (categoryLists.length === 0) return null;

        const IconComponent = categoryIcons[category] || List;
        const categoryColorClass = categoryColors[category] || 'bg-gray-600/20 border-gray-600/30 text-gray-400';

        return (
          <div key={category} className="mb-8">
            <div className="flex items-center mb-4" data-category-name={getCategoryTitle(category)}>
              <div className={`p-1.5 rounded-lg mr-2 ${categoryColorClass}`}>
                <IconComponent className="w-4 h-4" />
              </div>
              <h2 className="text-base font-semibold text-white">
                {getCategoryTitle(category)}
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-3">
              {categoryLists.map((list) => {
                let firstTmdbId = null;
                if (list.sample_items && list.sample_items.length > 0) {
                  firstTmdbId = list.sample_items[0].tmdb_id;
                } else if (list.sample_tmdb_ids && list.sample_tmdb_ids.length > 0) {
                  firstTmdbId = list.sample_tmdb_ids[0];
                }
                const posterPath = firstTmdbId ? posterPaths[firstTmdbId] : null;
                const posterUrl = posterPath ? (posterPath.startsWith('http') ? posterPath : `https://image.tmdb.org/t/p/w500${posterPath}`) : null;

                return (
                  <button
                    key={list.id}
                    onClick={() => onListClick(list)}
                    className="block w-full text-left"
                  >
                    <Card className="h-[160px] hover:border-plex-orange/50 transition-all duration-300 cursor-pointer group relative overflow-hidden flex flex-col">
                      {posterUrl && (
                        <div
                          data-parallax-bg
                          className="absolute inset-0 bg-cover bg-top bg-no-repeat opacity-35 will-change-transform"
                          style={{
                            backgroundImage: `url(${posterUrl})`,
                            transform: 'scale(1.25)',
                          }}
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/20 to-black/5" />

                      <div className="relative z-10 p-4 flex flex-col h-full">
                        <div className="flex items-center justify-between mb-2">
                          <h3 className="text-base font-semibold text-white drop-shadow-lg truncate mr-2">
                            {list.name}
                          </h3>
                          <div className="flex items-center gap-2 shrink-0">
                            {(list.item_count || list.movie_count || list.tv_count) ? (
                              <div className="bg-black/60 backdrop-blur-sm px-2 py-0.5 rounded text-xs text-gray-300">
                                {list.media_type === 'tv'
                                  ? `${list.tv_count || 0} TV shows`
                                  : list.media_type === 'mixed'
                                    ? `${list.movie_count || 0} movies, ${list.tv_count || 0} shows`
                                    : `${list.movie_count || 0} movies`
                                }
                              </div>
                            ) : null}
                            {list.is_pinned && (
                              <div className="bg-plex-orange/20 backdrop-blur-sm p-1 rounded border border-plex-orange/50" title="Pinned to Discover">
                                <PinFilled className="w-3 h-3 text-plex-orange" />
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex-grow">
                          {list.description && (
                            <p className="text-sm text-gray-200 line-clamp-2 drop-shadow-md">
                              {list.description}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center justify-between text-xs text-gray-300 mt-3">
                          <span className="drop-shadow-sm">Synced: {formatLastSynced(list.last_synced)}</span>
                        </div>
                      </div>
                    </Card>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
};

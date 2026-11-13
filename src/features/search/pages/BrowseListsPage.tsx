import React, { useState, useEffect, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../../shared/utils/api';
import { Card } from '../../../shared/components/ui/Card';
import { Button } from '../../../shared/components/ui/Button';
import { List, Trophy, Calendar, Film, Home, Settings, PinFilled } from '../../../shared/components/ui/icons';
import { useBreadcrumbs } from '../../../shared/contexts/BreadcrumbContext';
import { useAuth } from '../../authentication/AuthContext';
import { CuratedListsSettings } from '../../settings/components/CuratedListsSettings';
import { Modal } from '../../../shared/components/ui/Modal';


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
  sample_tmdb_ids?: number[]; // Legacy support
  sample_items?: Array<{ tmdb_id: number; media_type: string }>; // New format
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

export const BrowseListsPage: React.FC = () => {
  const { addBreadcrumb, breadcrumbs } = useBreadcrumbs();
  const { user, loading: authLoading } = useAuth();
  const [lists, setLists] = useState<CuratedList[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [groupedLists, setGroupedLists] = useState<Record<string, CuratedList[]>>({});
  // Settings › Collections links here with ?manage=1 to open the manager directly.
  const [searchParams] = useSearchParams();
  const [showManageModal, setShowManageModal] = useState(() => searchParams.get('manage') === '1');
  const [posterPaths, setPosterPaths] = useState<Record<number, string>>({});

  // Add this page to breadcrumb trail
  useEffect(() => {
    addBreadcrumb({
      id: 'browse-lists',
      name: 'Collections',
      path: '/list',
      state: {}
    });
  }, [addBreadcrumb]);

  useEffect(() => {
    fetchLists();
  }, []);

  const fetchPosterPaths = useCallback(async () => {
    try {
      const newPosterPaths: Record<number, string> = {};

      // Get all unique TMDB IDs from lists (support both old and new format)
      const itemsToFetch: Array<{ tmdb_id: number; media_type: string }> = [];

      lists.forEach(list => {
        // New format with sample_items
        if (list.sample_items && list.sample_items.length > 0) {
          // Just get first item for background
          const firstItem = list.sample_items[0];
          if (firstItem) {
            itemsToFetch.push(firstItem);
          }
        }
        // Legacy format with sample_tmdb_ids
        else if (list.sample_tmdb_ids && list.sample_tmdb_ids.length > 0) {
          itemsToFetch.push({
            tmdb_id: list.sample_tmdb_ids[0],
            media_type: 'movie'
          });
        }
      });

      // Fetch poster paths for each TMDB ID
      await Promise.all(
        itemsToFetch.map(async (item) => {
          try {
            // Use appropriate API endpoint based on media type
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

  useEffect(() => {
    // Group lists by category
    const grouped = lists.reduce((acc, list) => {
      const category = list.category || 'other';
      if (!acc[category]) {
        acc[category] = [];
      }
      acc[category].push(list);
      return acc;
    }, {} as Record<string, CuratedList[]>);

    // Sort lists within each category alphabetically by name
    Object.keys(grouped).forEach(category => {
      grouped[category].sort((a, b) => a.name.localeCompare(b.name));
    });

    setGroupedLists(grouped);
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
      <div className="w-full px-4 sm:px-6 lg:px-8 pb-32 sm:pb-24" style={{ paddingTop: 'calc(var(--app-header-offset) + 1rem)' }}>
          <div className="animate-pulse">
            <div className="h-8 bg-plex-gray rounded w-64 mb-4"></div>
            <div className="h-4 bg-plex-gray rounded w-96 mb-8"></div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
              {[...Array(8)].map((_, i) => (
                <div key={i} className="h-48 bg-plex-gray rounded-lg"></div>
              ))}
            </div>
          </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="w-full px-4 sm:px-6 lg:px-8 pb-32 sm:pb-24" style={{ paddingTop: 'calc(var(--app-header-offset) + 1rem)' }}>
          <div className="text-center py-16">
            <div className="bg-red-900/20 border border-red-700/30 rounded-lg p-6 max-w-md mx-auto">
              <p className="text-red-400 mb-4">{error}</p>
              <Button onClick={fetchLists} className="bg-red-600 hover:bg-red-700">
                Try Again
              </Button>
            </div>
          </div>
      </div>
    );
  }

  if (lists.length === 0) {
    return (
      <>
        <div className="w-full px-4 sm:px-6 lg:px-8 pb-32 sm:pb-24" style={{ paddingTop: 'calc(var(--app-header-offset) + 1rem)' }}>
          <div className="mb-8">
            {/* Breadcrumb Navigation - hidden on mobile/tablet where title shows in header */}
            <div className="hidden lg:inline-flex items-center bg-black/40 backdrop-blur-sm rounded-lg px-3 py-2 border border-white/10 mb-6">
              <Link
                to="/"
                className="inline-flex items-center text-white hover:text-plex-orange transition-colors"
              >
                <Home className="w-4 h-4 mr-1" />
                Home
              </Link>
              {breadcrumbs.length > 0 && (
                <div className="flex items-center">
                  {breadcrumbs.map((crumb, index) => (
                    <React.Fragment key={crumb.id}>
                      <span className="text-gray-400 mx-2">&gt;</span>
                      {index === breadcrumbs.length - 1 ? (
                        <span className="text-white">
                          {crumb.name}
                        </span>
                      ) : (
                        <Link
                          to={crumb.path}
                          state={crumb.state}
                          className="text-white hover:text-plex-orange transition-colors"
                        >
                          {crumb.name}
                        </Link>
                      )}
                    </React.Fragment>
                  ))}
                </div>
              )}
            </div>

            <div className="hidden lg:flex items-center justify-between mb-4">
              <p className="text-gray-300">
                Discover movies from award-winning collections, decades, and film festivals
              </p>

              {!authLoading && user && user.isAdmin && (
                <Button
                  onClick={() => setShowManageModal(true)}
                  className="bg-plex-orange hover:bg-plex-orange-dark flex-shrink-0 ml-4"
                >
                  <Settings className="w-4 h-4 mr-2" />
                  Manage Collections
                </Button>
              )}
            </div>
          </div>

          <div className="text-center py-8">
            <div className="bg-plex-gray/20 border border-plex-gray/30 rounded-lg p-6 max-w-md mx-auto">
              <List className="w-12 h-12 text-gray-400 mx-auto mb-4" />
              <p className="text-gray-300 mb-4">No curated collections available</p>
              <p className="text-sm text-gray-400">
                {!authLoading && user && user.isAdmin ? (
                  <>Click "Manage Collections" above to configure and sync curated movie collections from Trakt.tv</>
                ) : (
                  <>Collections may be disabled or not yet synced. Check back later!</>
                )}
              </p>
            </div>
          </div>
        </div>

        {/* Lists Management Modal */}
        {showManageModal && (
          <Modal
            isOpen={showManageModal}
            onClose={() => {
              setShowManageModal(false);
              fetchLists(); // Refresh lists when modal closes
            }}
            title="Manage Curated Collections"
            size="xl"
          >
            <CuratedListsSettings
              settings={[]} // Settings are managed internally by the component
              onSettingChange={() => {}} // Not needed for this modal context
            />
          </Modal>
        )}
      </>
    );
  }

  return (
    <>
      <div className="min-h-screen w-full px-4 sm:px-6 lg:px-8 pb-32 sm:pb-24" style={{ paddingTop: 'calc(var(--app-header-offset) + 1rem)' }}>
        <div className="mb-8">
          <div className="hidden lg:flex items-center justify-between mb-4">
            <p className="text-gray-300">
              Discover movies from award-winning collections, decades, and film festivals
            </p>

            {!authLoading && user && user.isAdmin && (
              <Button
                onClick={() => setShowManageModal(true)}
                className="bg-plex-orange hover:bg-plex-orange-dark flex-shrink-0 ml-4"
              >
                <Settings className="w-4 h-4 mr-2" />
                Manage Collections
              </Button>
            )}
          </div>
        </div>

        {Object.keys(groupedLists).map((category) => {
          const categoryLists = groupedLists[category];
          if (categoryLists.length === 0) return null;

          const IconComponent = categoryIcons[category] || List;
          const categoryColorClass = categoryColors[category] || 'bg-gray-600/20 border-gray-600/30 text-gray-400';

          return (
            <div key={category} className="mb-12">
              {/* Hide header for collections category */}
              {category !== 'collections' && (
                <div className="flex items-center mb-6">
                  <div className={`p-2 rounded-lg mr-3 ${categoryColorClass}`}>
                    <IconComponent className="w-5 h-5" />
                  </div>
                  <h2 className="text-xl font-semibold text-white">
                    {getCategoryTitle(category)}
                  </h2>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                {categoryLists.map((list) => {
                  // Get poster path for the first item in the list (support both formats)
                  let firstTmdbId = null;
                  if (list.sample_items && list.sample_items.length > 0) {
                    firstTmdbId = list.sample_items[0].tmdb_id;
                  } else if (list.sample_tmdb_ids && list.sample_tmdb_ids.length > 0) {
                    firstTmdbId = list.sample_tmdb_ids[0];
                  }
                  const posterPath = firstTmdbId ? posterPaths[firstTmdbId] : null;
                  // Handle both full URLs and just paths
                  const posterUrl = posterPath ? (posterPath.startsWith('http') ? posterPath : `https://image.tmdb.org/t/p/w500${posterPath}`) : null;
                  
                  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const centerX = rect.left + rect.width / 2;
                    const centerY = rect.top + rect.height / 2;
                    const mouseX = e.clientX - centerX;
                    const mouseY = e.clientY - centerY;
                    
                    // Calculate rotation values (more visible effect)
                    const rotateX = (mouseY / rect.height) * -15; // Increased for visibility
                    const rotateY = (mouseX / rect.width) * 15;   // Increased for visibility
                    
                    // Apply transforms
                    const card = e.currentTarget;
                    const backgroundEl = card.querySelector('.parallax-background') as HTMLElement;
                    const contentEl = card.querySelector('.parallax-content') as HTMLElement;
                    
                    if (backgroundEl) {
                      // Background moves slightly in the opposite direction
                      backgroundEl.style.transform = `scale(1.1) translateX(${-mouseX * 0.05}px) translateY(${-mouseY * 0.05}px)`;
                    }
                    
                    if (contentEl) {
                      // Content has subtle 3D rotation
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
                    <div key={list.id} className="h-full">
                      <div
                        className="h-full"
                        onMouseMove={handleMouseMove}
                        onMouseLeave={handleMouseLeave}
                        style={{ transformStyle: 'preserve-3d' }}
                      >
                        <Link to={`/list/${list.id}`} className="block h-full">
                          <Card className="h-full min-h-[200px] lg:hover:border-plex-orange/50 transition-all duration-300 cursor-pointer group relative overflow-hidden transform-gpu lg:hover:scale-105 flex flex-col">
                        {/* Poster Background */}
                        {posterUrl && (
                          <div
                            className="parallax-background absolute inset-0 bg-cover bg-top bg-no-repeat opacity-20 lg:group-hover:opacity-30 transition-all duration-300 ease-out"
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
                        <div className="parallax-content relative z-10 p-6 lg:transition-transform lg:duration-300 lg:ease-out flex flex-col h-full" style={{ willChange: 'transform' }}>
                          <div className="flex items-start justify-between mb-3">
                            <div className={`p-2 rounded-lg ${categoryColorClass} lg:group-hover:scale-110 transition-transform duration-200 backdrop-blur-sm`}>
                              <IconComponent className="w-5 h-5" />
                            </div>
                            <div className="flex items-center gap-2">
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
                              {list.is_pinned && (
                                <div className="bg-plex-orange/20 backdrop-blur-sm p-1.5 rounded border border-plex-orange/50" title="Pinned to Discover">
                                  <PinFilled className="w-3.5 h-3.5 text-plex-orange" />
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex-grow">
                            <h3 className="text-lg font-semibold text-white mb-2 lg:group-hover:text-plex-orange transition-colors duration-200 drop-shadow-lg">
                              {list.name}
                            </h3>

                            {list.description && (
                              <p className="text-sm text-gray-200 line-clamp-2 drop-shadow-md">
                                {list.description}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center justify-between text-xs text-gray-300 mt-4">
                            <span className="drop-shadow-sm">Synced: {formatLastSynced(list.last_synced)}</span>
                            <span className="hidden lg:inline-block opacity-0 lg:group-hover:opacity-100 transition-opacity duration-200 text-plex-orange font-medium">
                              Browse →
                            </span>
                          </div>
                        </div>
                          </Card>
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        {/* Lists Management Modal */}
        {showManageModal && (
          <Modal
            isOpen={showManageModal}
            onClose={() => {
              setShowManageModal(false);
              fetchLists(); // Refresh lists when modal closes
            }}
            title="Manage Curated Collections"
            size="xl"
          >
            <CuratedListsSettings
              settings={[]} // Settings are managed internally by the component
              onSettingChange={() => {}} // Not needed for this modal context
            />
          </Modal>
        )}
      </div>
    </>
  );
};
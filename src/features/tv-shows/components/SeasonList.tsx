import React, { useState, useEffect } from 'react';
import { ChevronDown, ChevronRight, Calendar, Play, Drama } from '../../../shared/components/ui/icons';
import { FadeInPoster } from '../../../shared/components/ui/FadeInPoster';
import { Season, Episode } from '../../../shared/types';
import { EpisodeList } from './EpisodeList';
import { apiClient } from '../../../shared/utils/apiClient';
import { calculateAvailabilityState, SeasonAvailabilityState } from '../../../shared/utils/seasonUtils';

interface SeasonListProps {
  seasons: Season[];
  tvShowId: number;
  onEpisodeSelect?: (season: number, episode: number, selected: boolean) => void;
  selectedEpisodes?: { [seasonNumber: number]: number[] };
}

interface SeasonData extends Season {
  episodes?: Episode[];
  loading?: boolean;
  error?: string;
}

interface SeasonResponse extends Season {
  episodes?: Episode[];
}

export const SeasonList: React.FC<SeasonListProps> = ({
  seasons,
  tvShowId,
  onEpisodeSelect,
  selectedEpisodes = {}
}) => {
  const [expandedSeasons, setExpandedSeasons] = useState<Set<number>>(new Set());
  const [seasonData, setSeasonData] = useState<{ [key: number]: SeasonData }>(() => {
    const initialData: { [key: number]: SeasonData } = {};
    seasons.forEach(season => {
      initialData[season.season_number] = season;
    });
    return initialData;
  });

  // Load episodes data for availability checking (without expanding)
  const loadSeasonEpisodes = async (seasonNumber: number) => {
    const currentSeasonData = seasonData[seasonNumber];
    if (currentSeasonData.episodes || currentSeasonData.loading) {
      return; // Already loaded or loading
    }

    setSeasonData(prev => ({
      ...prev,
      [seasonNumber]: {
        ...prev[seasonNumber],
        loading: true,
        error: undefined
      }
    }));

    try {
      const seasonDetails = await apiClient.getTVShowSeason(tvShowId, seasonNumber);
      setSeasonData(prev => ({
        ...prev,
        [seasonNumber]: {
          ...prev[seasonNumber],
          ...seasonDetails,
          loading: false
        }
      }));
    } catch (error) {
      console.error('Error loading season details:', error);
      setSeasonData(prev => ({
        ...prev,
        [seasonNumber]: {
          ...prev[seasonNumber],
          loading: false,
          error: 'Failed to load episodes'
        }
      }));
    }
  };

  // Load episode data for seasons in parallel (improved performance)
  useEffect(() => {
    const loadRequiredSeasonEpisodes = async () => {
      // Only load seasons that don't already have episodes (first 3 seasons should already be loaded from enrichment)
      const seasonsNeedingEpisodes = seasons.filter(season =>
        !season.episodes || season.episodes.length === 0
      ).slice(0, 5); // Limit to first 5 additional seasons to avoid overwhelming

      // Load all seasons in parallel for better performance
      const loadPromises = seasonsNeedingEpisodes.map(season => {
        const currentData = seasonData[season.season_number];
        if (!currentData?.episodes?.length && !currentData?.loading) {
          return loadSeasonEpisodes(season.season_number);
        }
        return Promise.resolve();
      });

      // Wait for all seasons to load in parallel
      await Promise.all(loadPromises);
    };

    // Trigger loading immediately without delay
    loadRequiredSeasonEpisodes();
  }, [tvShowId, seasons.length]); // Run when tvShowId changes or season count changes

  const toggleSeason = async (seasonNumber: number) => {
    const isExpanding = !expandedSeasons.has(seasonNumber);
    
    if (isExpanding) {
      setExpandedSeasons(prev => new Set(prev).add(seasonNumber));
      // Load episodes if not already loaded
      await loadSeasonEpisodes(seasonNumber);
    } else {
      setExpandedSeasons(prev => {
        const newSet = new Set(prev);
        newSet.delete(seasonNumber);
        return newSet;
      });
    }
  };

  // Handle season-level selection (select/deselect all episodes in a season)
  const handleSeasonSelect = async (seasonNumber: number, selected: boolean, event: React.ChangeEvent<HTMLInputElement>) => {
    event.stopPropagation(); // Prevent season toggle when clicking checkbox
    
    const currentData = seasonData[seasonNumber];
    
    // If episodes aren't loaded yet, load them first
    if (!currentData?.episodes?.length && !currentData?.loading) {
      setSeasonData(prev => ({
        ...prev,
        [seasonNumber]: { ...prev[seasonNumber], loading: true, error: undefined }
      }));
      
      try {
        const episodeData = await apiClient.getTVShowSeason(tvShowId, seasonNumber);
        const episodes = (episodeData as SeasonResponse).episodes || [];
        
        setSeasonData(prev => ({
          ...prev,
          [seasonNumber]: {
            ...prev[seasonNumber],
            ...episodeData,
            loading: false,
            error: undefined
          }
        }));

        // Now select/deselect all unavailable episodes in this season
        if (onEpisodeSelect && episodes.length > 0) {
          episodes.forEach((episode: Episode) => {
            // Only select/deselect episodes that are not available on Plex
            if (!episode.isAvailableOnPlex) {
              onEpisodeSelect(seasonNumber, episode.episode_number, selected);
            }
          });
        }
      } catch (error) {
        console.error(`Error loading episodes for season ${seasonNumber}:`, error);
        setSeasonData(prev => ({
          ...prev,
          [seasonNumber]: {
            ...prev[seasonNumber],
            episodes: [],
            loading: false,
            error: 'Failed to load episodes'
          }
        }));
      }
    } else {
      // Episodes are already loaded, select/deselect unavailable ones only
      const episodes = currentData?.episodes || [];
      if (onEpisodeSelect && episodes.length > 0) {
        episodes.forEach((episode: Episode) => {
          // Only select/deselect episodes that are not available on Plex
          if (!episode.isAvailableOnPlex) {
            onEpisodeSelect(seasonNumber, episode.episode_number, selected);
          }
        });
      }
    }
  };

  // Get season availability state using consolidated utility
  const getSeasonAvailabilityState = (seasonNumber: number): SeasonAvailabilityState => {
    const currentData = seasonData[seasonNumber];
    return calculateAvailabilityState(currentData?.episodes || [], {
      loading: currentData?.loading || !currentData?.episodes
    });
  };

  // Get season selection state (none, partial, full) - considers all requestable episodes (unavailable + upcoming)
  const getSeasonSelectionState = (seasonNumber: number): 'none' | 'partial' | 'full' => {
    const selectedEpisodesInSeason = selectedEpisodes[seasonNumber] || [];
    const currentData = seasonData[seasonNumber];
    const totalAvailableEpisodes = currentData?.episodes?.filter(ep => !ep.isAvailableOnPlex).length || 0;
    
    if (selectedEpisodesInSeason.length === 0) return 'none';
    if (totalAvailableEpisodes === 0) return 'none';
    if (selectedEpisodesInSeason.length === totalAvailableEpisodes) return 'full';
    return 'partial';
  };

  const formatAirDate = (dateString?: string): string => {
    if (!dateString) return 'TBA';
    try {
      const date = new Date(dateString);
      if (isNaN(date.getTime())) return 'TBA';
      return date.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
      });
    } catch {
      return 'TBA';
    }
  };

  if (!seasons.length) {
    return (
      <div className="text-center py-8">
        <Drama className="w-12 h-12 text-gray-500 mx-auto mb-4" />
        <p className="text-gray-400">No seasons available</p>
      </div>
    );
  }

  // Sort seasons by season number (handle special seasons)
  const sortedSeasons = [...seasons].sort((a, b) => {
    // Put specials (season 0) at the end
    if (a.season_number === 0) return 1;
    if (b.season_number === 0) return -1;
    return a.season_number - b.season_number;
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center space-x-3 mb-6">
        <Drama className="w-6 h-6 text-plex-orange" />
        <h2 className="text-xl font-semibold text-white">Seasons</h2>
        <span className="text-sm text-gray-400">({seasons.length} season{seasons.length !== 1 ? 's' : ''})</span>
      </div>

      {sortedSeasons.map((season) => {
        const isExpanded = expandedSeasons.has(season.season_number);
        const currentSeasonData = seasonData[season.season_number] || season;
        const seasonSelectedEpisodes = selectedEpisodes[season.season_number] || [];
        const selectionState = getSeasonSelectionState(season.season_number);
        const availabilityState = getSeasonAvailabilityState(season.season_number);

        return (
          <div
            key={season.season_number}
            className="bg-white/5 backdrop-blur border border-white/10 rounded-lg overflow-hidden shadow-lg hover:bg-white/10 transition-colors duration-200"
          >
            {/* Season Header */}
            <button
              onClick={() => toggleSeason(season.season_number)}
              className="w-full p-4 text-left hover:bg-white/5 transition-colors duration-200 flex items-center justify-between cursor-pointer"
            >
              {/* Left side - Poster, Info, and Checkbox */}
              <div className="flex items-center space-x-4 flex-1">
                {/* Season Selection Checkbox - only show if there are unavailable episodes */}
                {onEpisodeSelect && availabilityState !== 'full' && (
                  <div className="flex-shrink-0">
                    <label className="flex items-center cursor-pointer group" title="Select all episodes in this season">
                      <input
                        type="checkbox"
                        checked={selectionState === 'full'}
                        ref={(input) => {
                          if (input) {
                            input.indeterminate = selectionState === 'partial';
                          }
                        }}
                        onChange={(e) => handleSeasonSelect(season.season_number, e.target.checked, e)}
                        onClick={(e) => e.stopPropagation()}
                        className="sr-only"
                      />
                      <div className={`w-5 h-5 rounded border-2 flex items-center justify-center transition-all duration-200 ${
                        selectionState === 'full'
                          ? 'bg-plex-orange border-plex-orange'
                          : selectionState === 'partial'
                          ? 'bg-plex-orange/50 border-plex-orange'
                          : 'border-gray-500 hover:border-plex-orange group-hover:bg-plex-orange/10'
                      }`}>
                        {selectionState === 'full' && (
                          <svg className="w-3 h-3 text-plex-black" fill="currentColor" viewBox="0 0 20 20">
                            <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                          </svg>
                        )}
                        {selectionState === 'partial' && (
                          <div className="w-2 h-0.5 bg-plex-black rounded"></div>
                        )}
                      </div>
                    </label>
                  </div>
                )}

                {/* Season Poster */}
                <div className="flex-shrink-0 w-16 h-24">
                  <FadeInPoster
                    posterPath={season.poster_path}
                    alt={season.name}
                    className="w-full h-full object-cover rounded border border-gray-600"
                  />
                </div>

                {/* Season Info */}
                <div className="flex-1 min-w-0">
                  <h3 className="text-lg font-semibold text-white mb-1">
                    {season.season_number === 0 ? 'Specials' : season.name}
                  </h3>
                  
                  {/* Season availability indicator */}
                  {availabilityState === 'full' && (
                    <div className="mb-3">
                      <span className="bg-green-900/80 text-green-200 px-2 py-1 rounded text-xs font-bold border border-green-600/50 flex items-center space-x-1 inline-flex">
                        <span>✓</span>
                        <span>Available on Plex</span>
                      </span>
                    </div>
                  )}
                  {availabilityState === 'partial' && (
                    <div className="mb-3">
                      <span className="bg-yellow-900/80 text-yellow-200 px-2 py-1 rounded text-xs font-bold border border-yellow-600/50 flex items-center space-x-1 inline-flex">
                        <span>◐</span>
                        <span>Partial season on Plex</span>
                      </span>
                    </div>
                  )}
                  
                  <div className="flex items-center gap-4 text-sm text-gray-400 mb-2">
                    <div className="flex items-center space-x-1">
                      <Play className="w-4 h-4" />
                      <span>{season.episode_count} episode{season.episode_count !== 1 ? 's' : ''}</span>
                    </div>
                    {season.air_date && (
                      <div className="flex items-center space-x-1">
                        <Calendar className="w-4 h-4" />
                        <span>{formatAirDate(season.air_date)}</span>
                      </div>
                    )}
                    {seasonSelectedEpisodes.length > 0 && (
                      <span className="text-plex-orange text-xs font-medium">
                        {seasonSelectedEpisodes.length} selected
                      </span>
                    )}
                  </div>
                  {season.overview && (
                    <p className="text-sm text-gray-300 line-clamp-2">
                      {season.overview}
                    </p>
                  )}
                </div>
              </div>

              {/* Expand/Collapse Icon */}
              <div className="flex-shrink-0 ml-4">
                {isExpanded ? (
                  <ChevronDown className="w-5 h-5 text-gray-400" />
                ) : (
                  <ChevronRight className="w-5 h-5 text-gray-400" />
                )}
              </div>
            </button>

            {/* Episodes */}
            {isExpanded && (
              <div className="border-t border-white/10 bg-black/20">
                <EpisodeList
                  episodes={currentSeasonData.episodes || []}
                  loading={currentSeasonData.loading || false}
                  error={currentSeasonData.error}
                  seasonNumber={season.season_number}
                  tvShowId={tvShowId}
                  onEpisodeSelect={onEpisodeSelect}
                  selectedEpisodes={seasonSelectedEpisodes}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
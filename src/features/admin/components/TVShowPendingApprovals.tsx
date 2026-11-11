import React from 'react';
import { useNavigate } from 'react-router-dom';
import { TMDBIcon, Clock } from '../../../shared/components/ui/icons';
import { TVShow } from '../../../shared/types';
import { useTVShowRequests } from '../../../shared/contexts/TVShowRequestContext';
import { useAuth } from '../../authentication/AuthContext';
import { FadeInPoster } from '../../../shared/components/ui/FadeInPoster';
import { useCachedTVShowEnrichment } from '../../../features/tv-shows/hooks/useCachedTVShowEnrichment';
import { formatTmdbRatingAsPercentage, isValidTmdbRating } from '../../../shared/utils/ratingUtils';
import { useSectionDetection } from '../../../shared/hooks/useSectionDetection';
import { countGroupedEpisodes } from '../../../shared/utils/tvShowTransformers';
import { useHorizontalScroll } from '../../../shared/hooks/useHorizontalScroll';
import { TVShowRequest } from '../../../shared/types';
import { extractYear } from '../../../shared/utils/dateUtils';

interface TVShowPendingApprovalsProps {
  title?: string;
}

// Component to display each TV show request with enrichment
interface TVShowRequestCardProps {
  request: TVShowRequest;
  onTVShowClick: (tvShow: TVShow) => void;
}

const TVShowRequestCard: React.FC<TVShowRequestCardProps> = ({ request, onTVShowClick }) => {
  const { enrichedTVShow, elementRef, isEnriching } = useCachedTVShowEnrichment(request.tvshow);
  // Fallback chain: enriched data → original request payload → skeleton/text.
  // Prevents "Unknown TV Show" placeholders during the enrichment window or
  // when a transient TMDB blip leaves enrichedTVShow undefined.
  const displayName = enrichedTVShow?.name || request.tvshow?.name || '';
  const displayPoster = enrichedTVShow?.poster_path || request.tvshow?.poster_path || null;
  
  
  // Format requested seasons/episodes
  const formatRequestDetails = () => {
    if (request.requestedSeasons === 'all') {
      return 'All seasons';
    } else if (Array.isArray(request.requestedSeasons)) {
      return `Season${request.requestedSeasons.length > 1 ? 's' : ''} ${request.requestedSeasons.join(', ')}`;
    } else if (request.requestedEpisodes) {
      const episodeCount = countGroupedEpisodes(request.requestedEpisodes);
      return `${episodeCount} episode${episodeCount > 1 ? 's' : ''}`;
    }
    return 'Requested';
  };

  return (
    <div 
      ref={elementRef}
      className="group cursor-pointer flex-shrink-0 w-36 sm:w-44"
      onClick={() => (enrichedTVShow || request.tvshow) && onTVShowClick((enrichedTVShow || request.tvshow) as TVShow)}
    >
      {/* Poster image as main card container */}
      <div className="card-hover-effect">
          <FadeInPoster
            posterPath={displayPoster}
            alt={displayName || 'TV show'}
            className="w-full aspect-[2/3] object-contain"
            fallbackClassName="w-full aspect-[2/3] bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center"
            skeletonWhileMissing={isEnriching}
          />

        {/* Request Status Badge */}
        <div className="absolute top-2 right-2 z-10">
          <div className="flex items-center space-x-1 px-2 py-0.5 rounded shadow-lg bg-yellow-900/50 border border-yellow-600 text-yellow-300">
            <Clock className="h-2.5 w-2.5" />
            <span className="text-xs font-medium">Wanted</span>
          </div>
        </div>

        {/* Request Details */}
        <div className="absolute bottom-2 left-2 right-2 z-10">
          <div className="bg-black/80 text-white text-xs px-2 py-1 rounded font-medium">
            {formatRequestDetails()}
          </div>
        </div>

        {/* Overlay on hover */}
        <div className="absolute top-0 left-0 right-0 bottom-0 bg-gradient-to-t from-black/70 via-transparent to-transparent opacity-0 lg:group-hover:opacity-100 transition-opacity duration-200"></div>
      </div>

      {/* TV Show Title and Info */}
      <div className="mt-2 space-y-1">
        <h3 className="text-white text-sm font-medium line-clamp-2 leading-tight">
          {displayName || (isEnriching ? (
            <span className="inline-block h-4 w-32 rounded bg-plex-gray/40 animate-pulse" aria-label="Loading title" />
          ) : 'Untitled show')}
        </h3>
        
        <div className="flex items-center justify-between text-xs text-gray-400">
          {enrichedTVShow?.first_air_date && (
            <span>{extractYear(enrichedTVShow.first_air_date)}</span>
          )}
          
          {/* TMDB Rating */}
          {enrichedTVShow?.vote_average && isValidTmdbRating(enrichedTVShow.vote_average) && (
            <div className="flex items-center space-x-1">
              <TMDBIcon className="h-3 w-3" />
              <span className="text-yellow-400">
                {formatTmdbRatingAsPercentage(enrichedTVShow.vote_average)}
              </span>
            </div>
          )}
        </div>

        {/* Requested by */}
        <div className="text-xs text-gray-500">
          by {request.requestedBy}
        </div>
      </div>
    </div>
  );
};

export const TVShowPendingApprovals: React.FC<TVShowPendingApprovalsProps> = ({ 
  title = "Pending TV Show Approvals" 
}) => {
  const { requests } = useTVShowRequests();
  const { user } = useAuth();
  const navigate = useNavigate();
  
  // Filter for pending (wanted) TV show requests
  const pendingRequests = requests.filter(request => request.status === 'wanted');
  
  const { sectionRef } = useSectionDetection('pending-tv-approvals');
  const { scrollContainerRef, scrollPosition, scrollbarWidth } = useHorizontalScroll(pendingRequests.length);

  const handleTVShowClick = (tvShow: TVShow) => {
    navigate(`/tv/${tvShow.id}`);
  };

  // Don't show section if user is not admin or no pending requests
  if (!user?.isAdmin || pendingRequests.length === 0) {
    return null;
  }

  return (
    <div ref={sectionRef} className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between mb-4 sm:mb-6">
        <div className="flex items-center space-x-2 sm:space-x-3">
          <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
            <Clock className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
            <h2 className="text-base sm:text-2xl font-bold text-white truncate">{title}</h2>
          </div>
          <span className="bg-plex-orange/20 text-plex-orange px-1.5 sm:px-2 py-0.5 sm:py-1 rounded text-xs sm:text-sm font-medium flex-shrink-0">
            {pendingRequests.length}
          </span>
        </div>
        <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent ml-3 sm:ml-6"></div>
      </div>

      {/* Scrollable TV Show Grid */}
      <div>
        {/* TV Shows Container */}
        <div
          ref={scrollContainerRef}
          className="flex space-x-4 overflow-x-auto scrollbar-hide pb-2"
          style={{ scrollBehavior: 'smooth' }}
        >
          {pendingRequests.map((request) => (
            <TVShowRequestCard
              key={request.id}
              request={request}
              onTVShowClick={handleTVShowClick}
            />
          ))}
        </div>
        
        {/* Horizontal scroll indicator */}
        {pendingRequests.length > 0 && scrollbarWidth < 100 && (
          <div className="mt-3 mx-4">
            <div className="h-0.5 bg-gray-800/50 rounded-full relative overflow-hidden">
              <div 
                className="h-full bg-gray-400/60 rounded-full absolute transition-all duration-150 ease-out"
                style={{ 
                  width: `${scrollbarWidth}%`,
                  left: `${scrollPosition * (100 - scrollbarWidth) / 100}%`
                }}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
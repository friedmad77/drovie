import React from 'react';
import { TMDBIcon, Shield } from '../../../shared/components/ui/icons';
import { Tooltip } from '../../../shared/components/ui/Tooltip';
import { RottenTomatoesIcon } from '../../../shared/components/ui/RottenTomatoesIcon';
import { MovieStatusDisplay } from './MovieStatusDisplay';
import { Movie } from '../../../shared/types';
import { MovieRequest } from '../../../shared/utils/apiTypes';
import { formatTmdbRatingAsPercentage, isValidTmdbRating } from '../../../shared/utils/ratingUtils';

interface MovieMetadataProps {
  enrichedMovie: Movie;
  isAvailable?: boolean;
  userRequest?: MovieRequest | null;
  anyMovieRequest?: MovieRequest | null;
  isRequestedByAnyone?: boolean;
}


export const MovieMetadata: React.FC<MovieMetadataProps> = ({
  enrichedMovie,
  isAvailable,
  userRequest,
  anyMovieRequest,
  isRequestedByAnyone
}) => {
  return (
    <div className="hidden lg:flex flex-wrap items-center gap-3 text-xs text-gray-300 mb-3">
      {isValidTmdbRating(enrichedMovie.vote_average) && (
        <Tooltip content={`TMDB Rating ${formatTmdbRatingAsPercentage(enrichedMovie.vote_average)}`} position="top">
          <div className="flex items-center space-x-1">
            <TMDBIcon className="h-7 w-7" />
            <span className="font-semibold text-white">{formatTmdbRatingAsPercentage(enrichedMovie.vote_average)}</span>
          </div>
        </Tooltip>
      )}
      
      {enrichedMovie.isManualOverride && (
        <div className="flex items-center space-x-1">
          <Shield className="h-3.5 w-3.5 text-plex-orange" />
          <span className="bg-plex-orange/20 text-plex-orange px-2 py-1 rounded text-xs font-bold border border-plex-orange/30">
            Manual Override
          </span>
        </div>
      )}
      
      {enrichedMovie?.rotten_tomatoes?.critics_score !== undefined && (
        <Tooltip content={`Rotten Tomatoes Critic Rating ${enrichedMovie.rotten_tomatoes.critics_score}%`} position="top">
          <div className="flex items-center space-x-1">
            <RottenTomatoesIcon 
              score={enrichedMovie.rotten_tomatoes.critics_score} 
              className="w-4 h-4" 
            />
            <span className="font-semibold text-white">
              {enrichedMovie.rotten_tomatoes.critics_score}%
            </span>
          </div>
        </Tooltip>
      )}
      
      {/* Movie Status - moved next to ratings */}
      <MovieStatusDisplay
        isAvailable={isAvailable || false}
        userRequest={userRequest || undefined}
        anyMovieRequest={anyMovieRequest || undefined}
        isRequestedByAnyone={isRequestedByAnyone || false}
      />
    </div>
  );
};
import React, { useState, useEffect } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { Card } from '../../../shared/components/ui/Card';
import { Button } from '../../../shared/components/ui/Button';
import { ChevronLeft, Film, TVIcon, Flag, ArrowUp, AlertCircle } from '../../../shared/components/ui/icons';
import { RottenTomatoesIcon } from '../../../shared/components/ui/RottenTomatoesIcon';
import { TMDBIcon } from '../../../shared/components/ui/icons';
import { useBreadcrumbs } from '../../../shared/contexts/BreadcrumbContext';
import { useAuth } from '../../authentication/AuthContext';
import apiClient from '../../../shared/utils/apiClient';
import { formatTmdbRatingAsPercentage, isValidTmdbRating } from '../../../shared/utils/ratingUtils';

interface PlexMediaDetails {
  plexRatingKey: string;
  mediaType: 'movie' | 'tv';
  tmdbId: number | null;
  title: string;
  year: number | null;
  fileSize: number | null;
  finalScore: number | null;
  scoreBreakdown: Record<string, unknown> | null;
  isUpgradeCandidate: boolean;
  markedForDeletion: boolean;
  markedForUpgrade: boolean;
  markedAt: string | null;
  lastCalculated: string | null;
  scoreId: number | null;
  viewCount: number;
  lastViewedAt: number | null;
  videoQuality: string | null;
  rottenTomatoesCritics: number | null;
  rottenTomatoesAudience: number | null;
  tmdbRating: number | null;
}

export const PlexMediaDetailsPage: React.FC = () => {
  const { plexRatingKey } = useParams<{ plexRatingKey: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { addBreadcrumb } = useBreadcrumbs();

  const mediaType = (searchParams.get('mediaType') || 'movie') as 'movie' | 'tv';

  const [details, setDetails] = useState<PlexMediaDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [marking, setMarking] = useState(false);

  useEffect(() => {
    addBreadcrumb({
      id: 'plex-media',
      name: 'Media Details',
      path: `/media/${plexRatingKey}`
    });
  }, [addBreadcrumb, plexRatingKey]);

  useEffect(() => {
    if (!plexRatingKey || !mediaType) return;

    const fetchDetails = async () => {
      try {
        setLoading(true);
        setError(null);
        const data = await apiClient.getPlexMediaDetails(plexRatingKey, mediaType);
        setDetails(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load media details');
      } finally {
        setLoading(false);
      }
    };

    fetchDetails();
  }, [plexRatingKey, mediaType]);

  const handleMark = async (action: 'mark-deletion' | 'unmark-deletion' | 'mark-upgrade' | 'unmark-upgrade') => {
    if (!details?.scoreId) return;

    try {
      setMarking(true);
      await apiClient.markMedia([{ id: details.scoreId, action }]);
      setDetails(prev =>
        prev
          ? {
              ...prev,
              markedForDeletion: action === 'mark-deletion' ? true : action === 'unmark-deletion' ? false : prev.markedForDeletion,
              markedForUpgrade: action === 'mark-upgrade' ? true : action === 'unmark-upgrade' ? false : prev.markedForUpgrade
            }
          : null
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update');
    } finally {
      setMarking(false);
    }
  };

  const formatFileSize = (bytes: number | null | undefined): string => {
    if (!bytes || bytes === 0) return '-';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let unitIndex = 0;
    let size = bytes;
    while (size >= 1024 && unitIndex < units.length - 1) {
      size /= 1024;
      unitIndex++;
    }
    return `${size.toFixed(size >= 10 ? 1 : 2)} ${units[unitIndex]}`;
  };

  const formatLastWatched = (timestamp: number | null | undefined): string => {
    if (!timestamp) return 'Never';
    try {
      const date = new Date(timestamp);
      const now = new Date();
      const diffMs = now.getTime() - date.getTime();
      const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
      if (diffDays < 1) return 'Today';
      if (diffDays === 1) return 'Yesterday';
      if (diffDays < 30) return `${diffDays}d ago`;
      if (diffDays < 365) return `${Math.floor(diffDays / 30)}mo ago`;
      return `${Math.floor(diffDays / 365)}y ago`;
    } catch {
      return 'Unknown';
    }
  };

  const getScoreColor = (score: number): string => {
    if (score <= 2) return 'text-red-400';
    if (score <= 4) return 'text-orange-400';
    if (score <= 6) return 'text-yellow-400';
    return 'text-green-400';
  };

  if (!user?.isAdmin) {
    return (
      <div className="min-h-screen bg-plex-black flex items-center justify-center">
        <Card className="p-8 text-center bg-plex-dark border-red-600">
          <AlertCircle className="h-12 w-12 text-red-400 mx-auto mb-4" />
          <h2 className="text-xl font-bold text-white mb-2">Access Denied</h2>
          <p className="text-gray-300">You need administrator privileges to access this page.</p>
        </Card>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-plex-black">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pt-24">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-plex-orange mx-auto mb-4" />
          <p className="text-gray-300 text-center">Loading media details...</p>
        </div>
      </div>
    );
  }

  if (error || !details) {
    return (
      <div className="min-h-screen bg-plex-black">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pt-24">
          <Card className="p-8 text-center bg-plex-dark border-red-600">
            <AlertCircle className="h-12 w-12 text-red-400 mx-auto mb-4" />
            <h2 className="text-xl font-bold text-white mb-2">Error</h2>
            <p className="text-gray-300 mb-4">{error || 'Media not found'}</p>
            <Button onClick={() => navigate(-1)} variant="secondary">
              <ChevronLeft className="h-4 w-4 mr-2" />
              Back
            </Button>
          </Card>
        </div>
      </div>
    );
  }

  const factors = (details.scoreBreakdown as { factors?: Record<string, unknown> })?.factors ?? {};

  return (
    <div className="min-h-screen bg-plex-black">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pt-24">
        <Button
          onClick={() => navigate(-1)}
          variant="ghost"
          className="text-gray-400 hover:text-white mb-6 -ml-2"
        >
          <ChevronLeft className="h-4 w-4 mr-2" />
          Back to Media Management
        </Button>

        <Card className="p-6">
          <div className="flex items-start gap-4 mb-6">
            <div className="p-3 bg-plex-gray rounded-lg">
              {details.mediaType === 'movie' ? (
                <Film className="h-12 w-12 text-blue-400" />
              ) : (
                <TVIcon className="h-12 w-12 text-orange-400" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <h1 className="text-2xl font-bold text-white">
                {details.title}
                {details.year && <span className="text-gray-400 font-normal"> ({details.year})</span>}
              </h1>
              <p className="text-gray-400 text-sm mt-1">
                {details.mediaType === 'movie' ? 'Movie' : 'TV Show'} on Plex
                {details.tmdbId && (
                  <span className="ml-2">
                    ·{' '}
                    <button
                      onClick={() => navigate(`/${details.mediaType}/${details.tmdbId}`)}
                      className="text-plex-orange hover:underline"
                    >
                      View TMDB details
                    </button>
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Score & Category */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
            {details.finalScore != null && (
              <div>
                <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Score</p>
                <p className={`text-2xl font-bold ${getScoreColor(details.finalScore)}`}>
                  {details.finalScore.toFixed(1)}
                </p>
              </div>
            )}
            <div>
              <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Category</p>
              <div className="flex flex-wrap gap-2">
                {details.isUpgradeCandidate && (
                  <span className="bg-blue-500/20 text-blue-400 border border-blue-600 px-2 py-0.5 rounded text-sm">
                    Upgrade Candidate
                  </span>
                )}
                {details.finalScore != null && details.finalScore <= 5 && !details.isUpgradeCandidate && (
                  <span className="bg-red-500/20 text-red-400 border border-red-600 px-2 py-0.5 rounded text-sm">
                    Deletion Candidate
                  </span>
                )}
                {details.markedForDeletion && (
                  <span className="text-red-400 flex items-center gap-1">
                    <Flag className="h-3.5 w-3" /> Marked for deletion
                  </span>
                )}
                {details.markedForUpgrade && (
                  <span className="text-blue-400 flex items-center gap-1">
                    <ArrowUp className="h-3.5 w-3" /> Marked for upgrade
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Metadata */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
            <div>
              <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Quality</p>
              <p className="text-white">{details.videoQuality || (factors.video_quality as string) || 'Unknown'}</p>
            </div>
            <div>
              <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Size</p>
              <p className="text-white">{formatFileSize(details.fileSize)}</p>
            </div>
            <div>
              <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Views</p>
              <p className="text-white">{details.viewCount ?? factors.view_count ?? 0}</p>
            </div>
            <div>
              <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Last Watched</p>
              <p className="text-white">
                {formatLastWatched(details.lastViewedAt ?? (factors.last_watched as number | null | undefined))}
              </p>
            </div>
          </div>

          {/* Ratings */}
          <div className="mb-6">
            <p className="text-xs text-gray-500 uppercase tracking-wide mb-2">Ratings</p>
            <div className="flex flex-wrap gap-4">
              {details.rottenTomatoesCritics != null && (
                <span className="flex items-center gap-2">
                  <RottenTomatoesIcon score={details.rottenTomatoesCritics} className="w-5 h-5" />
                  <span
                    className={
                      details.rottenTomatoesCritics >= 75
                        ? 'text-yellow-400'
                        : details.rottenTomatoesCritics >= 60
                          ? 'text-green-400'
                          : 'text-red-400'
                    }
                  >
                    {details.rottenTomatoesCritics}%
                  </span>
                </span>
              )}
              {isValidTmdbRating(details.tmdbRating) && (
                <span className="flex items-center gap-2">
                  <TMDBIcon className="h-5 w-5" />
                  <span className="text-white">{formatTmdbRatingAsPercentage(details.tmdbRating)}</span>
                </span>
              )}
              {details.rottenTomatoesCritics == null && !isValidTmdbRating(details.tmdbRating) && (
                <span className="text-gray-500">No ratings available</span>
              )}
            </div>
          </div>

          {/* Actions */}
          {details.scoreId && (
            <div className="pt-4 border-t border-gray-700">
              <p className="text-xs text-gray-500 uppercase tracking-wide mb-2">Actions</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() => handleMark(details.markedForDeletion ? 'unmark-deletion' : 'mark-deletion')}
                  variant="ghost"
                  className={details.markedForDeletion ? 'border-red-600 text-red-400' : ''}
                  disabled={marking}
                >
                  <Flag className="h-4 w-4 mr-1" />
                  {details.markedForDeletion ? 'Unmark Deletion' : 'Mark for Deletion'}
                </Button>
                <Button
                  onClick={() => handleMark(details.markedForUpgrade ? 'unmark-upgrade' : 'mark-upgrade')}
                  variant="ghost"
                  className={details.markedForUpgrade ? 'border-blue-600 text-blue-400' : ''}
                  disabled={marking}
                >
                  <ArrowUp className="h-4 w-4 mr-1" />
                  {details.markedForUpgrade ? 'Unmark Upgrade' : 'Mark for Upgrade'}
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};

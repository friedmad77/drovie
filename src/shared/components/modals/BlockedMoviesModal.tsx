import React, { useState, useEffect, useCallback } from 'react';
import { Trash2, Calendar, User, AlertCircle } from '../ui/icons';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { useAsyncOperation } from '../../../shared/hooks/useAsyncOperation';
import api from '../../utils/apiClient';
import type { BlockedMovieResponse } from '../../utils/apiTypes';

interface BlockedMoviesModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const BlockedMoviesModal: React.FC<BlockedMoviesModalProps> = ({
  isOpen,
  onClose
}) => {
  const [blockedMovies, setBlockedMovies] = useState<BlockedMovieResponse[]>([]);
  const [unblockingIds, setUnblockingIds] = useState<Set<number>>(new Set());
  const { loading, error, execute } = useAsyncOperation();

  const fetchBlockedMovies = useCallback(async () => {
    await execute(async () => {
      const movies = await api.getBlockedMovies();
      setBlockedMovies(movies);
    });
  }, [execute]);

  const handleUnblockMovie = async (movieId: number, title: string) => {
    if (!confirm(`Are you sure you want to unblock "${title}"?`)) {
      return;
    }

    try {
      setUnblockingIds(prev => new Set(prev).add(movieId));
      await api.unblockMovie(movieId);
      setBlockedMovies(prev => prev.filter(movie => movie.tmdb_id !== movieId));
    } catch (err) {
      console.error('Error unblocking movie:', err);
      alert(`Failed to unblock "${title}"`);
    } finally {
      setUnblockingIds(prev => {
        const newSet = new Set(prev);
        newSet.delete(movieId);
        return newSet;
      });
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchBlockedMovies();
    }
  }, [isOpen, fetchBlockedMovies]);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Blocked movies"
      size="lg"
    >
      <div className="px-6 pt-2 pb-4">
        <p className="text-gray-400 text-sm">These movies never appear in search and cannot be requested.</p>
      </div>
      {loading ? (
        <div className="p-8 text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-plex-orange mx-auto"></div>
          <p className="text-gray-400 mt-2">Loading blocked movies...</p>
        </div>
      ) : error ? (
        <div className="p-6">
          <div className="flex items-center space-x-2 text-red-400 bg-red-900/20 border border-red-600/30 rounded-lg p-4">
            <AlertCircle className="h-5 w-5 flex-shrink-0" />
            <span>{error}</span>
          </div>
        </div>
      ) : blockedMovies.length === 0 ? (
        <div className="p-8 text-center">
          <p className="text-gray-400">No blocked movies found</p>
        </div>
      ) : (
        <div className="p-6 space-y-4">
              {blockedMovies.map((movie) => (
                <div
                  key={movie.tmdb_id}
                  className="flex items-start space-x-4 p-4 bg-plex-black/50 rounded-lg border border-plex-gray-light/30"
                >
                  {/* Movie Poster */}
                  <div className="flex-shrink-0">
                    {movie.poster_path ? (
                      <img
                        src={`https://image.tmdb.org/t/p/w154${movie.poster_path}`}
                        alt={movie.title}
                        className="w-12 h-18 object-cover rounded"
                      />
                    ) : (
                      <div className="w-12 h-18 bg-plex-gray rounded flex items-center justify-center">
                        <span className="text-gray-500 text-xs">No Image</span>
                      </div>
                    )}
                  </div>

                  {/* Movie Info */}
                  <div className="flex-1 min-w-0">
                    <h3 className="text-white font-medium truncate" title={movie.title}>{movie.title}</h3>
                    {movie.release_date && (
                      <div className="flex items-center space-x-1 text-gray-400 text-sm mt-1">
                        <Calendar className="h-3 w-3" />
                        <span>{new Date(movie.release_date).getFullYear()}</span>
                      </div>
                    )}
                    {movie.overview && (
                      <p className="text-gray-400 text-sm mt-2 line-clamp-2">
                        {movie.overview}
                      </p>
                    )}
                    {movie.reason && (
                      <div className="mt-2">
                        <span className="text-red-400 text-sm font-medium">Reason: </span>
                        <span className="text-gray-300 text-sm">{movie.reason}</span>
                      </div>
                    )}
                    <div className="flex items-center space-x-4 text-xs text-gray-500 mt-2">
                      <div className="flex items-center space-x-1">
                        <User className="h-3 w-3" />
                        <span>Blocked by {movie.blocked_by}</span>
                      </div>
                      <div className="flex items-center space-x-1">
                        <Calendar className="h-3 w-3" />
                        <span>{new Date(movie.blocked_at).toLocaleDateString()}</span>
                      </div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex-shrink-0">
                    <Button
                      onClick={() => handleUnblockMovie(movie.tmdb_id, movie.title)}
                      disabled={unblockingIds.has(movie.tmdb_id)}
                      variant="danger"
                      size="sm"
                      className="flex items-center space-x-1"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>{unblockingIds.has(movie.tmdb_id) ? 'Unblocking...' : 'Unblock'}</span>
                    </Button>
                  </div>
                </div>
              ))}
          
          {/* Footer */}
          <div className="border-t border-plex-gray-light p-6">
            <div className="flex justify-between items-center">
              <p className="text-sm text-gray-400">
                {blockedMovies.length} blocked {blockedMovies.length === 1 ? 'movie' : 'movies'}
              </p>
              <Button onClick={onClose} variant="secondary">
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};
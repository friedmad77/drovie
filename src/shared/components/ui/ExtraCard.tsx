import React from 'react';
import { Play } from './icons';
import { Video } from '../../types';

interface ExtraCardProps {
  video: Video;
  onClick: (video: Video) => void;
}

export const ExtraCard: React.FC<ExtraCardProps> = ({ video, onClick }) => {
  // YouTube thumbnail URL - mqdefault is 320x180 (16:9)
  const thumbnailUrl = `https://img.youtube.com/vi/${video.key}/mqdefault.jpg`;

  return (
    <button
      onClick={() => onClick(video)}
      className="flex-shrink-0 w-56 sm:w-64 group text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-plex-orange focus-visible:ring-offset-2 focus-visible:ring-offset-gray-900 rounded-lg"
    >
      {/* Thumbnail Container - 16:9 aspect ratio */}
      <div className="relative w-full aspect-video rounded-lg overflow-hidden border-2 border-transparent transition-all duration-200 [@media(hover:hover)_and_(pointer:fine)]:group-hover:border-plex-orange">
        {/* Thumbnail Image */}
        <img
          src={thumbnailUrl}
          alt={video.name}
          className="w-full h-full object-cover"
          loading="lazy"
        />

        {/* Play Button Overlay (visible on hover) */}
        <div className="absolute inset-0 flex items-center justify-center bg-black/0 transition-all duration-200 [@media(hover:hover)_and_(pointer:fine)]:group-hover:bg-black/40">
          <div className="w-12 h-12 rounded-full bg-plex-orange/90 flex items-center justify-center opacity-0 scale-90 transition-all duration-200 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-hover:scale-100">
            <Play className="w-5 h-5 text-white" fill="currentColor" />
          </div>
        </div>

        {/* Mobile: Always show small play indicator */}
        <div className="absolute inset-0 flex items-center justify-center [@media(hover:hover)_and_(pointer:fine)]:hidden">
          <div className="w-8 h-8 rounded-full bg-black/60 flex items-center justify-center">
            <Play className="w-4 h-4 text-white" fill="currentColor" />
          </div>
        </div>
      </div>

      {/* Title and Type - styled like CastSection name/character */}
      <div className="mt-2 px-0.5 space-y-0.5">
        <h3 className="text-white text-sm font-medium truncate leading-tight">
          {video.name}
        </h3>
        <p className="text-gray-400 text-xs leading-tight">
          {video.type}
        </p>
      </div>
    </button>
  );
};

ExtraCard.displayName = 'ExtraCard';

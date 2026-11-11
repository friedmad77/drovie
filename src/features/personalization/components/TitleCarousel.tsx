import React from 'react';
import { Card } from '../../../shared/components/ui/Card';
import { getPosterUrl, handlePosterError } from '../../../shared/utils/posterUtils';
import { titleDetailHref } from '../utils/detailHref';
import type { ProfileTitleReference } from '../types';

interface Props {
  title: string;
  description: string;
  items: ProfileTitleReference[];
  variant?: 'default' | 'muted';
  emptyText?: string;
}

export const TitleCarousel: React.FC<Props> = ({
  title,
  description,
  items,
  variant = 'default',
  emptyText,
}) => {
  if (items.length === 0) {
    if (!emptyText) return null;
    return (
      <Card className="p-6 space-y-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-gray-500 text-sm">{emptyText}</p>
      </Card>
    );
  }
  return (
    <Card className="p-6 space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-gray-400 text-sm mt-1">{description}</p>
      </div>
      <div className="flex gap-3 overflow-x-auto -mx-1 px-1 pb-2 scrollbar-hide">
        {items.map(item => (
          <a
            key={`${item.mediaType}-${item.tmdbId}`}
            href={titleDetailHref(item)}
            className={`group flex-shrink-0 w-32 sm:w-36 ${variant === 'muted' ? 'opacity-70 hover:opacity-100' : ''}`}
          >
            <div
              className={`relative aspect-[2/3] rounded-lg overflow-hidden bg-white/5 border border-white/10 group-hover:border-plex-orange transition-colors ${
                variant === 'muted' ? 'grayscale group-hover:grayscale-0 transition-all' : ''
              }`}
            >
              <img
                src={getPosterUrl(item.posterPath, 1)}
                alt={item.title}
                onError={handlePosterError}
                className="w-full h-full object-cover"
                loading="lazy"
              />
            </div>
            <div className="mt-2">
              <div className="text-white text-sm font-medium line-clamp-2 leading-tight">
                {item.title}
              </div>
              {item.year !== null && (
                <div className="text-gray-500 text-xs mt-0.5">{item.year}</div>
              )}
            </div>
          </a>
        ))}
      </div>
    </Card>
  );
};

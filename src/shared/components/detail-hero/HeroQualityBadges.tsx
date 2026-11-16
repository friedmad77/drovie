import React, { useEffect, useState } from 'react';
import { apiClient } from '../../utils/apiClient';
import { qualityBadges, type MediaInfo } from './qualityBadges';

const cache = new Map<string, MediaInfo>();

const CHIP = 'inline-flex items-center rounded px-1.5 py-px text-[11px] font-bold leading-tight';
const OUTLINE = `${CHIP} border border-white/40 text-white/90`;

/**
 * 4K / Dolby Vision / Dolby Atmos / CC badges for the file on Plex.
 * Renders nothing until the answer arrives, and nothing at all when Plex
 * has no file or can't be reached.
 */
export const HeroQualityBadges: React.FC<{ ratingKey?: string | null; className?: string }> = ({ ratingKey, className = '' }) => {
  const [info, setInfo] = useState<MediaInfo | null>(() => (ratingKey ? cache.get(ratingKey) ?? null : null));

  useEffect(() => {
    if (!ratingKey || !/^\d+$/.test(ratingKey)) {
      setInfo(null);
      return;
    }
    const hit = cache.get(ratingKey);
    if (hit) {
      setInfo(hit);
      return;
    }
    let cancelled = false;
    apiClient
      .get<MediaInfo>(`/api/plex/media-info/${ratingKey}`)
      .then((result) => {
        cache.set(ratingKey, result);
        if (!cancelled) setInfo(result);
      })
      .catch(() => {
        if (!cancelled) setInfo(null);
      });
    return () => {
      cancelled = true;
    };
  }, [ratingKey]);

  const badges = qualityBadges(info);
  if (badges.length === 0) return null;

  return (
    <span data-testid="hero-quality-badges" className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      {badges.map((b) => (
        <span
          key={b.key}
          title={b.title}
          className={b.filled ? `${CHIP} bg-white/85 text-black` : OUTLINE}
        >
          {b.label}
        </span>
      ))}
    </span>
  );
};
HeroQualityBadges.displayName = 'HeroQualityBadges';

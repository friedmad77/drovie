import React from 'react';
import { DetailHeroSkeleton } from '../detail-hero/DetailHeroSkeleton';
import { useSidebarLayout } from '../../hooks/useSidebarLayout';
import { appUrl } from '../../utils/basePath';
import { ShelfPageSkeleton } from '../ui/ShelfSkeleton';
import type { BootSkeletonVariant } from '../../utils/bootSkeleton';

/**
 * Stands in for the app while `/api/auth/me` answers on a refresh or a direct
 * link, so a detail page, Home or Discover opens on its skeleton instead of a
 * bare spinner. It
 * draws an inert outline of the header and sidebar (the real ones need the
 * signed-in user) at their real sizes, so nothing moves when the app takes over.
 */
export const BootSkeleton: React.FC<{ variant: BootSkeletonVariant }> = ({ variant }) => {
  const { isDesktop, marginStyle, marginLeft } = useSidebarLayout();
  return (
    <div className="relative min-h-screen bg-plex-black font-plex" data-testid="boot-skeleton">
      {/* The app's own backdrop (see App.tsx), so the tone doesn't change on takeover */}
      <div
        className="fixed inset-0"
        style={{
          backgroundColor: '#3f4245',
          backgroundImage: `url(${appUrl('static/images/backgrounds/plex-auth-bg.png')})`,
          backgroundSize: '100% 100%',
        }}
      />
      <div className="absolute inset-0 bg-black/60" />
      <div
        className="fixed left-0 right-0 z-[200] border-b border-white/10 bg-plex-dark/80 shadow-lg shadow-black/20 backdrop-blur-xl supports-[backdrop-filter]:bg-plex-dark/60"
        style={{
          top: 'var(--promo-banner-h, 0px)',
          paddingTop: 'var(--safe-area-inset-top)',
          height: 'var(--app-header-self-height)',
        }}
      >
        {/* The wordmark sits where the real header puts it, after the menu button. */}
        <div className="flex h-16 items-center pl-[76px]">
          <img src={appUrl('static/images/logos/drovie-wordmark.svg')} alt="Drovie" className="h-[22px] w-auto" />
        </div>
      </div>
      {isDesktop && (
        <div
          aria-hidden="true"
          className="fixed left-0 top-0 z-[150] h-full border-r border-white/10 bg-plex-dark/80 shadow-lg shadow-black/20 backdrop-blur-xl supports-[backdrop-filter]:bg-plex-dark/60"
          style={{ width: marginLeft }}
        />
      )}
      <main className="relative" style={marginStyle}>
        {variant === 'shelves' ? (
          // Same spacing as RequestPage and DiscoverPage put around their shelves.
          <div className="min-h-screen pb-32 sm:pb-24">
            <div className="w-full" style={{ paddingTop: 'calc(var(--app-header-offset) + 1rem)' }} />
            <div className="w-full pl-4 sm:pl-6 lg:pl-8 lg:pt-6">
              <ShelfPageSkeleton />
            </div>
          </div>
        ) : (
          <DetailHeroSkeleton variant={variant} />
        )}
      </main>
    </div>
  );
};
BootSkeleton.displayName = 'BootSkeleton';

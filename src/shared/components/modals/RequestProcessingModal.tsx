import React, { useEffect } from 'react';
import { CheckCircle, Loader2, Clock, Zap, Info } from '../ui/icons';
import { SignalStrength } from '../ui/SignalStrength';
import { FadeInPoster } from '../ui/FadeInPoster';
import { BottomDrawer } from '../ui/BottomDrawer';
import { useViewportDetection } from '../../hooks/useViewportDetection';
import { useCapabilities } from '../../hooks/useCapabilities';
import { SetupPrompt } from '../ui/SetupPrompt';
import { SETUP_PATHS } from '../../utils/setupPaths';
import { arrHandling, type RequestMediaType } from '../../types/capabilities';

export interface ProcessingStep {
  id: string;
  label: string;
  status: 'pending' | 'processing' | 'completed' | 'error';
  icon?: React.ReactNode;
  errorMessage?: string;
}

export interface TorrentAvailabilityResult {
  count: number;
  healthScore: number;
  bestQuality: string | null;
  bestSeeders: number;
}

interface RequestProcessingModalProps {
  isOpen: boolean;
  movieTitle: string;
  moviePoster?: string;
  /** Which "Download with" choice applies. Defaults to movie. */
  mediaType?: RequestMediaType;
  steps: ProcessingStep[];
  torrentAvailability?: TorrentAvailabilityResult | null;
  isComplete: boolean;
  onClose: () => void;
}

const ARR_NAME = { radarr: 'Radarr', sonarr: 'Sonarr' } as const;

export const RequestProcessingModal: React.FC<RequestProcessingModalProps> = ({
  isOpen,
  movieTitle,
  moviePoster,
  mediaType = 'movie',
  steps,
  torrentAvailability,
  isComplete,
  onClose
}) => {
  const { isMobile, isTablet } = useViewportDetection();
  const isSmallOrMedium = isMobile || isTablet;
  const capabilities = useCapabilities();
  // Radarr and Sonarr search their own indexers, so when one downloads this
  // media type a Jackett count says nothing about whether it will be found.
  const arr = arrHandling(capabilities, mediaType);
  // Without Jackett nothing is searched, so there's no availability to show.
  // Only an explicit false hides it: unknown keeps the normal flow.
  const torrentSearchOff = capabilities?.torrentSearch === false;
  const hideTorrentAvailability = torrentSearchOff || !!arr;

  // Handle escape key and body scroll lock (desktop only)
  useEffect(() => {
    if (!isOpen || isSmallOrMedium) return;

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isComplete) {
        onClose();
      }
    };

    document.addEventListener('keydown', handleEscape);
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleEscape);
      document.body.style.overflow = 'auto';
    };
  }, [isOpen, isComplete, onClose, isSmallOrMedium]);

  if (!isOpen) return null;

  const getStepIcon = (step: ProcessingStep) => {
    if (step.icon) return step.icon;
    
    switch (step.status) {
      case 'completed':
        return <CheckCircle className="h-5 w-5 text-green-400" />;
      case 'processing':
        return <Loader2 className="h-5 w-5 text-blue-400 animate-spin" />;
      case 'error':
        return <div className="h-5 w-5 rounded-full bg-red-500 flex items-center justify-center">
          <span className="text-white text-xs">!</span>
        </div>;
      default:
        return <div className="h-5 w-5 rounded-full bg-gray-600"></div>;
    }
  };

  const getStepTextColor = (step: ProcessingStep) => {
    switch (step.status) {
      case 'completed':
        return 'text-green-400';
      case 'processing':
        return 'text-blue-400';
      case 'error':
        return 'text-red-400';
      default:
        return 'text-gray-400';
    }
  };

  const getAvailabilityMessage = () => {
    if (!torrentAvailability) return null;
    
    const { count, healthScore, bestQuality, bestSeeders } = torrentAvailability;
    
    if (count === 0) {
      return {
        icon: <Clock className="h-5 w-5 text-yellow-400" />,
        title: "Limited Availability",
        message: "No torrents found currently. Your request has been submitted and we'll keep checking for availability.",
        color: "text-yellow-400"
      };
    }
    
    if (healthScore >= 3) {
      return {
        icon: <Zap className="h-5 w-5 text-green-400" />,
        title: "Excellent Availability!",
        message: `Great news! Found ${count} high-quality torrents${bestQuality ? ` including ${bestQuality}` : ''} with ${bestSeeders} seeders. Your request should be processed quickly!`,
        color: "text-green-400"
      };
    }
    
    if (healthScore >= 2) {
      return {
        icon: <CheckCircle className="h-5 w-5 text-blue-400" />,
        title: "Good Availability",
        message: `Found ${count} torrent${count > 1 ? 's' : ''}${bestQuality ? ` including ${bestQuality}` : ''} available. Your request should be processed within a reasonable time.`,
        color: "text-blue-400"
      };
    }
    
    return {
      icon: <Clock className="h-5 w-5 text-yellow-400" />,
      title: "Limited Availability",
      message: `Found ${count} torrent${count > 1 ? 's' : ''} but with limited seeders. Your request may take longer to process.`,
      color: "text-yellow-400"
    };
  };

  const availabilityInfo = getAvailabilityMessage();

  // The availability step is dropped entirely when torrent search isn't set up,
  // or when Radarr or Sonarr does the searching.
  const visibleSteps = hideTorrentAvailability ? steps.filter(step => step.id !== 'availability') : steps;
  const availabilityStep = visibleSteps.find(step => step.id === 'availability');
  const isCheckingAvailability = availabilityStep?.status === 'processing';

  // Skeleton while the check is queued or running. Once the step is done with
  // no result, show nothing rather than a spinner that never resolves.
  const shouldShowSkeleton = isCheckingAvailability
    || (!!availabilityStep && availabilityStep.status === 'pending' && !torrentAvailability);
  

  // Skeleton loader component for availability section
  const AvailabilitySkeleton = () => (
    <div className="bg-white/10 border border-white/20 rounded-xl p-4 mb-6 backdrop-blur-sm shadow-xl">
      <div className="flex items-start space-x-3 mb-3">
        {/* Animated checking icon */}
        <Loader2 className="h-5 w-5 text-blue-400 animate-spin" />
        <div className="flex-1">
          {/* Title - actual text since we know what we're checking */}
          <h3 className="font-medium text-blue-400 mb-1">
            Checking Torrent Availability...
          </h3>
          {/* Message skeleton */}
          <div className="space-y-1">
            <div className="h-3 bg-white/15 rounded w-full animate-pulse" style={{ animationDelay: '0.3s' }}></div>
            <div className="h-3 bg-white/15 rounded w-3/4 animate-pulse" style={{ animationDelay: '0.4s' }}></div>
          </div>
        </div>
      </div>

      {/* Bottom section skeleton */}
      <div className="flex items-center justify-between mt-3 pt-3 border-t border-white/20">
        <div className="flex items-center space-x-2">
          {/* Signal strength skeleton */}
          <div className="flex space-x-1">
            {[...Array(4)].map((_, i) => (
              <div
                key={i}
                className="w-2 h-3 bg-white/20 rounded animate-pulse"
                style={{ animationDelay: `${0.5 + i * 0.1}s` }}
              ></div>
            ))}
          </div>
          {/* Count skeleton */}
          <div className="h-3 bg-white/15 rounded w-8 animate-pulse" style={{ animationDelay: '0.9s' }}></div>
        </div>
        {/* Quality skeleton */}
        <div className="h-3 bg-white/15 rounded w-16 animate-pulse" style={{ animationDelay: '1s' }}></div>
      </div>
    </div>
  );

  // Content component - shared by both modal and drawer
  // showHeader prop controls whether to show poster and title (hidden in drawer since title is in drawer header)
  const ProcessingContent = ({ showHeader = true }: { showHeader?: boolean }) => (
    <>
      {/* Header - only shown on desktop modal */}
      {showHeader && (
        <div className="text-center mb-6">
          {/* Movie Poster Thumbnail */}
          <div className="flex justify-center mb-4">
            <div className="w-16 h-24 rounded-xl overflow-hidden shadow-2xl border border-white/30 bg-white/10 backdrop-blur-sm">
              <FadeInPoster
                posterPath={moviePoster && moviePoster.trim() !== '' && moviePoster !== 'undefined' ? moviePoster : null}
                alt={movieTitle}
                className="w-full h-full object-cover"
                fallbackClassName="w-full h-full bg-white/10 flex items-center justify-center"
              />
            </div>
          </div>

          <h2 className="text-xl font-semibold text-white mb-2">Processing Request</h2>
          <p className="text-gray-400 text-sm">
            Submitting your request for "{movieTitle}"
          </p>
        </div>
      )}

      {/* Movie title subtitle - only in drawer (no header) */}
      {!showHeader && (
        <p className="text-gray-400 text-sm text-center mb-4">
          Submitting request for "{movieTitle}"
        </p>
      )}

      {/* Processing Steps */}
      <div className="space-y-4 mb-6">
        {visibleSteps.map((step) => (
          <div key={step.id} className="flex items-center space-x-3">
            {getStepIcon(step)}
            <div className="flex-1">
              <p className={`text-sm font-medium ${getStepTextColor(step)}`}>
                {step.label}
              </p>
              {step.status === 'error' && step.errorMessage && (
                <p className="text-red-400 text-xs mt-1">{step.errorMessage}</p>
              )}
            </div>
            {step.status === 'processing' && (
              <div className="flex space-x-1">
                <div className="w-1 h-1 bg-blue-400 rounded-full animate-pulse"></div>
                <div className="w-1 h-1 bg-blue-400 rounded-full animate-pulse" style={{ animationDelay: '0.2s' }}></div>
                <div className="w-1 h-1 bg-blue-400 rounded-full animate-pulse" style={{ animationDelay: '0.4s' }}></div>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Torrent Availability Section */}
      {shouldShowSkeleton && (
        <AvailabilitySkeleton />
      )}

      {!hideTorrentAvailability && !shouldShowSkeleton && torrentAvailability && availabilityInfo && (
        <div className="bg-white/10 border border-white/20 rounded-xl p-4 mb-6 backdrop-blur-sm shadow-xl animate-in fade-in-0 duration-500">
          <div className="flex items-start space-x-3 mb-3">
            {availabilityInfo.icon}
            <div className="flex-1">
              <h3 className={`font-medium ${availabilityInfo.color} mb-1`}>
                {availabilityInfo.title}
              </h3>
              <p className="text-gray-300 text-sm">{availabilityInfo.message}</p>
            </div>
          </div>

          {torrentAvailability.count > 0 && (
            <div className="flex items-center justify-between mt-3 pt-3 border-t border-white/20">
              <div className="flex items-center space-x-2">
                <SignalStrength
                  strength={torrentAvailability.healthScore}
                  count={torrentAvailability.count}
                  size="sm"
                />
              </div>
              {torrentAvailability.bestQuality && (
                <div className="text-xs text-gray-400">
                  Best: {torrentAvailability.bestQuality}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {arr && isComplete && (
        <div className="bg-white/10 border border-white/20 rounded-xl p-4 mb-6 backdrop-blur-sm shadow-xl" data-testid="arr-handles-request">
          <div className="flex items-start space-x-3">
            <Info className="h-5 w-5 text-blue-400 flex-shrink-0" />
            <div className="flex-1">
              <h3 className="font-medium text-blue-400 mb-1">{ARR_NAME[arr]} handles this</h3>
              <p className="text-gray-300 text-sm">
                Your request is saved. {ARR_NAME[arr]} searches its own indexers and downloads it, once approved if your requests need approval.
              </p>
            </div>
          </div>
        </div>
      )}

      {!arr && torrentSearchOff && isComplete && (
        <SetupPrompt
          className="mb-6"
          title="No availability check"
          message="Your request is saved. Torrent search isn't set up, so nobody checked whether it can be found yet."
          settingsPath={SETUP_PATHS.torrentSearch}
          actionLabel="Set up Jackett"
          onNavigate={onClose}
        />
      )}

      {/* Action Button */}
      <div className="text-center mt-6">
        <button
          onClick={onClose}
          disabled={!isComplete}
          className={`w-full px-6 py-3 rounded-xl font-medium shadow-lg border transition-all duration-200 ${
            isComplete
              ? 'bg-gradient-to-r from-plex-orange to-orange-500 text-white hover:from-plex-orange/90 hover:to-orange-500/90 border-orange-400/30 backdrop-blur-sm cursor-pointer'
              : 'bg-gray-600 text-gray-400 border-gray-600/30 cursor-not-allowed opacity-50'
          }`}
        >
          {isComplete ? 'Continue' : 'Processing...'}
        </button>
      </div>
    </>
  );

  // Render drawer on mobile/tablet, modal on desktop
  if (isSmallOrMedium) {
    return (
      <BottomDrawer
        isOpen={isOpen}
        onClose={isComplete ? onClose : () => {}}
        title="Processing Request"
        zIndex={99999}
        backdropZIndex={99998}
      >
        <ProcessingContent showHeader={false} />
      </BottomDrawer>
    );
  }

  // Desktop modal
  return (
    <div className="fixed inset-0 z-[99999] flex items-center justify-center">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-md"
        onClick={isComplete ? onClose : undefined}
      />

      {/* Glass Modal */}
      <div className="relative bg-white/[0.12] border border-white/30 rounded-2xl shadow-2xl max-w-md w-full mx-4 p-6 backdrop-blur-3xl z-10">
        <ProcessingContent />
      </div>
    </div>
  );
};
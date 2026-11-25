import React from 'react';
import { CircularProgress } from '../../../shared/components/ui/CircularProgress';
import { Search } from '../../../shared/components/ui/icons';
import { SEARCHING_CAPTION, type RequestProgress } from '../utils/requestProgress';

const episodeCount = (p: Extract<RequestProgress, { kind: 'downloading' }>): string | null =>
  p.episodes && p.episodes.total > 1
    ? `${p.episodes.downloading} of ${p.episodes.total} episodes`
    : null;

/**
 * Download/search progress for one row of My requests.
 * `overlay` covers a grid poster like the shelf cards' ring; `inline` sits
 * under the status badge in the list view.
 */
export const RequestProgressIndicator: React.FC<{
  progress: RequestProgress;
  variant: 'overlay' | 'inline';
}> = ({ progress, variant }) => {
  if (progress.kind === 'searching') {
    const text = SEARCHING_CAPTION[progress.provider];
    return variant === 'overlay' ? (
      <div
        data-testid="request-searching"
        className="absolute bottom-1 sm:bottom-2 left-1 sm:left-2 right-1 sm:right-2 z-10 flex items-center justify-center gap-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] sm:text-xs text-gray-200 group-hover:opacity-0 transition-opacity"
      >
        <Search className="w-3 h-3 flex-shrink-0" />
        <span className="truncate">{text}</span>
      </div>
    ) : (
      <span data-testid="request-searching" className="flex items-center gap-1 text-[10px] sm:text-xs text-gray-400 whitespace-nowrap">
        <Search className="w-3 h-3 flex-shrink-0" />
        {text}
      </span>
    );
  }

  const { displayProgress, indeterminate, isDownloaded, plexMissing } = progress.progress;
  const count = episodeCount(progress);
  const ring = (size: number, strokeWidth: number) => (
    <CircularProgress
      progress={displayProgress}
      indeterminate={indeterminate}
      complete={isDownloaded}
      warning={plexMissing}
      status={progress.status || undefined}
      isStalled={progress.isStalled}
      size={size}
      strokeWidth={strokeWidth}
      className="drop-shadow-lg flex-shrink-0"
    />
  );

  if (variant === 'overlay') {
    return (
      <div
        data-testid="request-progress"
        className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/60 group-hover:opacity-0 transition-opacity"
      >
        {ring(64, 4)}
        {progress.caption && (
          <span className="px-2 text-center text-[10px] leading-tight text-gray-200 drop-shadow-lg">
            {progress.caption}
          </span>
        )}
        {count && (
          <span className="px-2 text-center text-[10px] leading-tight text-gray-300 drop-shadow-lg">{count}</span>
        )}
      </div>
    );
  }

  return (
    <div data-testid="request-progress" className="flex items-center gap-1.5">
      {/* 40px is the smallest ring whose fixed text-xs percentage fits inside it. */}
      {ring(40, 3)}
      {(progress.caption || count) && (
        <div className="flex flex-col text-[10px] sm:text-xs leading-tight text-gray-400 min-w-0">
          {progress.caption && <span className="whitespace-nowrap">{progress.caption}</span>}
          {count && <span className="whitespace-nowrap">{count}</span>}
        </div>
      )}
    </div>
  );
};

RequestProgressIndicator.displayName = 'RequestProgressIndicator';

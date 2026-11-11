import React from 'react';

interface CircularProgressProps {
  progress: number; // 0-100
  size?: number; // diameter in pixels
  strokeWidth?: number;
  className?: string;
  // Put.io transfer status. When 'COMPLETING', render a purple
  // "finalizing" variant and suppress the "done" checkmark even at 100%
  // — COMPLETING pins percent_done at 100 while put.io finishes post-
  // download processing.
  status?: string;
  // When true, renders a muted amber "stalled" variant regardless of
  // status. Takes precedence over status-derived variants.
  isStalled?: boolean;
  // Whether the TRANSFER is finished, which is not the same question as whether
  // the ring reads 100. The processor's library download legitimately reaches
  // 100% partway through the final mile — rclone is done, but the copy to the
  // media share has not started and the file is not on the server yet. Callers
  // that know the difference pass it explicitly; omitting it keeps the historic
  // `progress >= 100` rule for the surfaces that have no better information.
  complete?: boolean;
  // When true, nothing has measured the current phase — the spinner runs but
  // no arc is drawn, no percentage is printed and the checkmark is suppressed
  // whatever `progress` says. Used for the final-mile stages the backend
  // cannot measure: the cron window before rclone starts, and the copy to the
  // media share, which is a plain `cp`. Printing "0%" there would fabricate a
  // measurement that was never taken.
  indeterminate?: boolean;
  // When true, renders an amber "attention" variant: a full ring, no spinner
  // and an exclamation mark in place of the checkmark/percentage. For a
  // transfer put.io finished long ago that Plex never picked up — it must never
  // read as complete. Takes precedence over every other variant, `isStalled`
  // included.
  warning?: boolean;
}

export const CircularProgress: React.FC<CircularProgressProps> = ({
  progress,
  size = 40,
  strokeWidth = 3,
  className = '',
  status,
  isStalled = false,
  indeterminate = false,
  warning = false,
  complete
}) => {
  // Safely handle invalid progress values to prevent NaN in SVG attributes
  const safeProgress = typeof progress === 'number' && !isNaN(progress) ? progress : 0;
  const normalizedProgress = Math.min(Math.max(safeProgress, 0), 100);

  // Derive effective visual variant. warning > stalled > completing > downloading.
  const effectiveVariant: 'attention' | 'stalled' | 'completing' | 'downloading' = warning
    ? 'attention'
    : isStalled
      ? 'stalled'
      : (status === 'COMPLETING' ? 'completing' : 'downloading');
  const isAttention = effectiveVariant === 'attention';

  const isFinalizing = effectiveVariant === 'completing';
  // `indeterminate` and the non-'downloading' variants still veto completion
  // outright: an unmeasured phase cannot be done, and COMPLETING pins
  // percent_done at 100 while put.io is demonstrably still working.
  const isComplete =
    !indeterminate &&
    effectiveVariant === 'downloading' &&
    (complete ?? normalizedProgress >= 100);

  // Ensure size and strokeWidth are valid numbers
  const safeSize = typeof size === 'number' && !isNaN(size) && size > 0 ? size : 40;
  const safeStrokeWidth = typeof strokeWidth === 'number' && !isNaN(strokeWidth) && strokeWidth > 0 ? strokeWidth : 3;

  const radius = Math.max((safeSize - safeStrokeWidth) / 2, 1); // Ensure positive radius
  const circumference = radius * 2 * Math.PI;
  // An arc is itself a measurement, so an indeterminate ring draws none: a full
  // offset leaves the track empty under the spinning gradient.
  const strokeDashoffset = isAttention
    ? 0
    : indeterminate
    ? circumference
    : circumference - (normalizedProgress / 100) * circumference;

  // Checkmark dimensions scaled to the circle size
  const checkmarkSize = safeSize * 0.4; // 40% of circle size
  const checkmarkStroke = Math.max(safeStrokeWidth, 2.5); // At least 2.5px for visibility

  const activeStroke =
    (effectiveVariant === 'stalled' || isAttention) ? '#d97706' :
    isFinalizing ? '#a855f7' : '#3b82f6';
  const activeStrokeBg =
    (effectiveVariant === 'stalled' || isAttention) ? 'rgba(217, 119, 6, 0.2)' :
    isFinalizing ? 'rgba(168, 85, 247, 0.2)' : 'rgba(59, 130, 246, 0.2)';
  const activeText =
    (effectiveVariant === 'stalled' || isAttention) ? 'text-amber-500' :
    isFinalizing ? 'text-purple-400' : 'text-blue-400';
  const spinnerGradient =
    (effectiveVariant === 'stalled' || isAttention)
      ? 'conic-gradient(from 0deg, #d97706 0deg, #d97706 90deg, transparent 90deg, transparent 360deg)'
      : isFinalizing
        ? 'conic-gradient(from 0deg, #a855f7 0deg, #a855f7 90deg, transparent 90deg, transparent 360deg)'
        : 'conic-gradient(from 0deg, #3b82f6 0deg, #3b82f6 90deg, transparent 90deg, transparent 360deg)';

  return (
    <div className={`relative ${className}`} style={{ width: safeSize, height: safeSize }}>
      {/* Animated spinning ring - only show when not complete. When stalled,
          freeze the rotation in place to reinforce that no progress is being
          made. */}
      {!isComplete && !isAttention && (
        <div
          className="absolute inset-0 rounded-full animate-spin opacity-60"
          style={{
            animationDuration: '2s',
            animationPlayState: effectiveVariant === 'stalled' ? 'paused' : 'running',
            background: spinnerGradient,
            padding: '2px'
          }}
        >
          <div className="w-full h-full rounded-full bg-plex-dark"></div>
        </div>
      )}

      {/* Progress circle */}
      <svg
        className="absolute inset-0 transform -rotate-90"
        width={safeSize}
        height={safeSize}
      >
        {/* Background circle */}
        <circle
          cx={safeSize / 2}
          cy={safeSize / 2}
          r={radius}
          stroke={isComplete ? "rgba(34, 197, 94, 0.2)" : activeStrokeBg}
          strokeWidth={safeStrokeWidth}
          fill="transparent"
        />

        {/* Progress circle */}
        <circle
          cx={safeSize / 2}
          cy={safeSize / 2}
          r={radius}
          stroke={isComplete ? "#22c55e" : activeStroke}
          strokeWidth={safeStrokeWidth}
          fill="transparent"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          className="transition-all duration-500 ease-in-out"
        />
      </svg>

      {/* Progress percentage text OR animated checkmark */}
      <div className="absolute inset-0 flex items-center justify-center">
        {isAttention ? (
          <span
            data-testid="circular-progress-warning"
            role="img"
            aria-label="Not found on Plex"
            className={`text-base font-bold leading-none ${activeText}`}
          >
            !
          </span>
        ) : isComplete ? (
          <svg
            width={checkmarkSize}
            height={checkmarkSize}
            viewBox="0 0 24 24"
            fill="none"
            className="animate-checkmark-draw"
          >
            <path
              d="M4 12.5L9.5 18L20 6"
              stroke="#22c55e"
              strokeWidth={checkmarkStroke}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="checkmark-path"
              style={{
                strokeDasharray: 30,
                strokeDashoffset: 0,
                animation: 'checkmark-draw 0.4s ease-out forwards'
              }}
            />
          </svg>
        ) : indeterminate ? (
          // Deliberately empty: the spinning ring is the whole message.
          <span data-testid="circular-progress-indeterminate" className="sr-only">
            Working
          </span>
        ) : (
          <span className={`text-xs font-bold ${activeText}`}>
            {Math.round(normalizedProgress)}%
          </span>
        )}
      </div>

      {/* CSS animation for checkmark draw effect */}
      <style>{`
        @keyframes checkmark-draw {
          0% {
            stroke-dashoffset: 30;
            opacity: 0;
          }
          20% {
            opacity: 1;
          }
          100% {
            stroke-dashoffset: 0;
            opacity: 1;
          }
        }
      `}</style>
    </div>
  );
};
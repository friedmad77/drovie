import React from 'react';

interface SizeRangeVisualizerProps {
  minSize: number;
  optimalSize: number;
  maxSize: number;
  title: string;
}

export const SizeRangeVisualizer: React.FC<SizeRangeVisualizerProps> = ({
  minSize,
  optimalSize,
  maxSize,
  title
}) => {
  // Calculate percentages for visualization
  const range = maxSize - minSize;
  const optimalPosition = range > 0 ? ((optimalSize - minSize) / range) * 100 : 50;

  // Define zones
  const optimalZoneStart = Math.max(0, optimalPosition - 20);
  const optimalZoneEnd = Math.min(100, optimalPosition + 20);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs text-gray-400">
        <span>{title}</span>
        <span className="font-medium">Min: {minSize}GB | Optimal: {optimalSize}GB | Max: {maxSize}GB</span>
      </div>

      {/* Visual Range Bar */}
      <div className="relative h-10 bg-gray-800 rounded-lg overflow-hidden border border-gray-700">
        {/* Red zones (outside acceptable range) */}
        <div className="absolute inset-0 bg-red-900/30" />

        {/* Yellow zones (acceptable but not optimal) */}
        <div
          className="absolute top-0 h-full bg-yellow-600/30"
          style={{
            left: '0%',
            width: `${optimalZoneStart}%`
          }}
        />
        <div
          className="absolute top-0 h-full bg-yellow-600/30"
          style={{
            left: `${optimalZoneEnd}%`,
            width: `${100 - optimalZoneEnd}%`
          }}
        />

        {/* Green zone (optimal) */}
        <div
          className="absolute top-0 h-full bg-green-600/40"
          style={{
            left: `${optimalZoneStart}%`,
            width: `${optimalZoneEnd - optimalZoneStart}%`
          }}
        />

        {/* Optimal marker */}
        <div
          className="absolute top-0 h-full w-0.5 bg-green-400 shadow-lg"
          style={{
            left: `${optimalPosition}%`
          }}
        >
          <div className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 bg-green-400 rounded-full shadow-lg" />
          <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 bg-green-400 rounded-full shadow-lg" />
        </div>

        {/* Min marker */}
        <div className="absolute top-0 left-0 h-full w-0.5 bg-gray-500">
          <div className="absolute top-1/2 -translate-y-1/2 -left-1 w-3 h-3 border-2 border-gray-500 bg-gray-900 rounded-sm" />
        </div>

        {/* Max marker */}
        <div className="absolute top-0 right-0 h-full w-0.5 bg-gray-500">
          <div className="absolute top-1/2 -translate-y-1/2 -right-1 w-3 h-3 border-2 border-gray-500 bg-gray-900 rounded-sm" />
        </div>
      </div>

      {/* Legend */}
      <div className="flex items-center gap-4 text-xs">
        <div className="flex items-center gap-1">
          <div className="w-3 h-3 bg-red-900/30 border border-red-700 rounded" />
          <span className="text-gray-400">Out of range</span>
        </div>
        <div className="flex items-center gap-1">
          <div className="w-3 h-3 bg-yellow-600/30 border border-yellow-700 rounded" />
          <span className="text-gray-400">Acceptable</span>
        </div>
        <div className="flex items-center gap-1">
          <div className="w-3 h-3 bg-green-600/40 border border-green-700 rounded" />
          <span className="text-gray-400">Optimal (±20%)</span>
        </div>
      </div>
    </div>
  );
};

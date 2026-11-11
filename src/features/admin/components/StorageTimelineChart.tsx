import React, { useState, useEffect, useRef, useMemo } from 'react';
import { HardDrive } from '../../../shared/components/ui/icons';

interface StorageTimelineData {
  date: string;
  usedGB: number;
  freeGB: number;
  moviesGB?: number;
  tvGB?: number;
  otherGB?: number;
}

interface StorageTimelineChartProps {
  data: StorageTimelineData[];
  metric: 'used' | 'free';
  color: string;
  isVisible?: boolean;
}

export const StorageTimelineChart: React.FC<StorageTimelineChartProps> = ({
  data,
  metric,
  color,
  isVisible = true
}) => {
  const [hoveredPoint, setHoveredPoint] = useState<number | null>(null);
  const [tooltipPosition, setTooltipPosition] = useState<{ x: number; y: number } | null>(null);
  const [dimensions, setDimensions] = useState({ width: 800, height: 250 });
  const containerRef = useRef<HTMLDivElement>(null);

  // Update dimensions when container resizes
  useEffect(() => {
    const updateDimensions = () => {
      if (containerRef.current) {
        const containerWidth = containerRef.current.offsetWidth;
        const width = Math.max(containerWidth, 300);
        const height = Math.max(250, Math.min(350, width * 0.3)); // 3.3:1 aspect ratio, capped at 350px height
        setDimensions({ width, height });
      }
    };

    updateDimensions();
    window.addEventListener('resize', updateDimensions);
    return () => window.removeEventListener('resize', updateDimensions);
  }, []);

  // Fill in missing days for smooth line
  const fillMissingDays = (data: StorageTimelineData[]) => {
    if (data.length === 0) return [];

    const startDate = new Date(data[0].date);
    const endDate = new Date(data[data.length - 1].date);

    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
      console.warn('Invalid dates in chart data, returning empty array');
      return [];
    }

    const filledData: StorageTimelineData[] = [];
    const dataMap = new Map(data.map(d => {
      const dateStr = d.date.split('T')[0];
      return [dateStr, d];
    }));

    let lastValue: StorageTimelineData | null = null;
    for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
      const dateStr = d.toISOString().split('T')[0];
      const existing = dataMap.get(dateStr);
      if (existing) {
        lastValue = existing;
        filledData.push(existing);
      } else if (lastValue) {
        // Use previous day's value if no data for this day
        filledData.push({
          date: dateStr,
          usedGB: lastValue.usedGB,
          freeGB: lastValue.freeGB
        });
      } else {
        // First day with no data - use 0
        filledData.push({
          date: dateStr,
          usedGB: 0,
          freeGB: 0
        });
      }
    }

    return filledData;
  };

  const filledData = useMemo(() =>
    data && data.length > 0 ? fillMissingDays(data) : [],
    [data]
  );

  // Check if we have per-library data for stacked chart
  const hasStackedData = useMemo(() => {
    if (metric !== 'used' || filledData.length === 0) return false;
    return filledData.some(d => d.moviesGB !== undefined || d.tvGB !== undefined || d.otherGB !== undefined);
  }, [filledData, metric]);

  const maxValue = useMemo(() => {
    if (filledData.length === 0) return 1;
    const values = filledData.map(d => metric === 'used' ? d.usedGB : d.freeGB);
    return Math.max(...values, 1);
  }, [filledData, metric]);

  // Responsive chart dimensions with NaN safety
  const safeWidth = typeof dimensions.width === 'number' && !isNaN(dimensions.width) && dimensions.width > 0 ? dimensions.width : 800;
  const safeHeight = typeof dimensions.height === 'number' && !isNaN(dimensions.height) && dimensions.height > 0 ? dimensions.height : 250;

  const padding = {
    top: 20,
    right: Math.max(30, safeWidth * 0.03),
    bottom: 60,
    left: Math.max(80, safeWidth * 0.12)
  };
  const chartWidth = Math.max(1, safeWidth - padding.left - padding.right);
  const chartHeight = Math.max(1, safeHeight - padding.top - padding.bottom);

  // Calculate points for the area chart
  const points = useMemo(() => filledData.length > 0 ? filledData.map((d, i) => {
    const value = metric === 'used' ? d.usedGB : d.freeGB;
    const safeValue = typeof value === 'number' && !isNaN(value) ? value : 0;
    const safeIndex = typeof i === 'number' && !isNaN(i) ? i : 0;
    const denominator = Math.max(filledData.length - 1, 1);

    const x = padding.left + (safeIndex / denominator) * chartWidth;
    const y = padding.top + chartHeight - (safeValue / maxValue) * chartHeight;

    return {
      x: isNaN(x) ? padding.left : x,
      y: isNaN(y) ? padding.top + chartHeight : y,
      data: d,
      value: safeValue
    };
  }) : [], [filledData, padding.left, chartWidth, padding.top, chartHeight, maxValue, metric]);

  // Create smooth path for the line
  const createSmoothPath = (chartPoints: Array<{ x: number; y: number; data: StorageTimelineData; value: number }>) => {
    if (chartPoints.length < 2) return '';

    const startX = typeof chartPoints[0].x === 'number' && !isNaN(chartPoints[0].x) ? chartPoints[0].x : padding.left;
    const startY = typeof chartPoints[0].y === 'number' && !isNaN(chartPoints[0].y) ? chartPoints[0].y : padding.top + chartHeight;

    let path = `M ${startX} ${startY}`;

    for (let i = 1; i < chartPoints.length; i++) {
      const prev = chartPoints[i - 1];
      const curr = chartPoints[i];
      const next = chartPoints[i + 1];

      const safeCurrentX = typeof curr.x === 'number' && !isNaN(curr.x) ? curr.x : padding.left;
      const safeCurrentY = typeof curr.y === 'number' && !isNaN(curr.y) ? curr.y : padding.top + chartHeight;
      const safePrevX = typeof prev.x === 'number' && !isNaN(prev.x) ? prev.x : padding.left;
      const safePrevY = typeof prev.y === 'number' && !isNaN(prev.y) ? prev.y : padding.top + chartHeight;

      if (i === 1) {
        const cp1x = safePrevX + (safeCurrentX - safePrevX) * 0.3;
        const cp1y = safePrevY;
        const cp2x = safeCurrentX - (safeCurrentX - safePrevX) * 0.3;
        const cp2y = safeCurrentY;

        const safeCP1X = typeof cp1x === 'number' && !isNaN(cp1x) ? cp1x : safePrevX;
        const safeCP1Y = typeof cp1y === 'number' && !isNaN(cp1y) ? cp1y : safePrevY;
        const safeCP2X = typeof cp2x === 'number' && !isNaN(cp2x) ? cp2x : safeCurrentX;
        const safeCP2Y = typeof cp2y === 'number' && !isNaN(cp2y) ? cp2y : safeCurrentY;

        path += ` C ${safeCP1X} ${safeCP1Y}, ${safeCP2X} ${safeCP2Y}, ${safeCurrentX} ${safeCurrentY}`;
      } else if (i === chartPoints.length - 1) {
        const cp1x = safePrevX + (safeCurrentX - safePrevX) * 0.3;
        const cp1y = safePrevY;
        const cp2x = safeCurrentX - (safeCurrentX - safePrevX) * 0.3;
        const cp2y = safeCurrentY;

        const safeCP1X = typeof cp1x === 'number' && !isNaN(cp1x) ? cp1x : safePrevX;
        const safeCP1Y = typeof cp1y === 'number' && !isNaN(cp1y) ? cp1y : safePrevY;
        const safeCP2X = typeof cp2x === 'number' && !isNaN(cp2x) ? cp2x : safeCurrentX;
        const safeCP2Y = typeof cp2y === 'number' && !isNaN(cp2y) ? cp2y : safeCurrentY;

        path += ` C ${safeCP1X} ${safeCP1Y}, ${safeCP2X} ${safeCP2Y}, ${safeCurrentX} ${safeCurrentY}`;
      } else {
        const safeNextX = next && typeof next.x === 'number' && !isNaN(next.x) ? next.x : safeCurrentX;
        const safeNextY = next && typeof next.y === 'number' && !isNaN(next.y) ? next.y : safeCurrentY;

        const cp1x = safePrevX + (safeCurrentX - safePrevX) * 0.5;
        const cp1y = safePrevY + (safeCurrentY - safePrevY) * 0.5;
        const cp2x = safeCurrentX - (safeNextX - safePrevX) * 0.1;
        const cp2y = safeCurrentY - (safeNextY - safePrevY) * 0.1;

        const safeCP1X = typeof cp1x === 'number' && !isNaN(cp1x) ? cp1x : safePrevX;
        const safeCP1Y = typeof cp1y === 'number' && !isNaN(cp1y) ? cp1y : safePrevY;
        const safeCP2X = typeof cp2x === 'number' && !isNaN(cp2x) ? cp2x : safeCurrentX;
        const safeCP2Y = typeof cp2y === 'number' && !isNaN(cp2y) ? cp2y : safeCurrentY;

        path += ` C ${safeCP1X} ${safeCP1Y}, ${safeCP2X} ${safeCP2Y}, ${safeCurrentX} ${safeCurrentY}`;
      }
    }

    return path;
  };

  const pathData = createSmoothPath(points);

  // Create area path (line + bottom line + close)
  const areaPath = points.length > 0 && pathData ? (() => {
    const lastPoint = points[points.length - 1];
    const safeLastX = typeof lastPoint.x === 'number' && !isNaN(lastPoint.x) ? lastPoint.x : padding.left;
    const safeBottomY = padding.top + chartHeight;
    return pathData + ` L ${safeLastX} ${safeBottomY} L ${padding.left} ${safeBottomY} Z`;
  })() : '';

  // Create stacked area paths for used storage breakdown
  const stackedPaths = useMemo(() => {
    if (!hasStackedData || metric !== 'used' || filledData.length === 0) return null;

    const libraryTypes: Array<{ key: 'moviesGB' | 'tvGB' | 'otherGB'; color: string; name: string }> = [
      { key: 'otherGB', color: 'rgb(168, 85, 247)', name: 'Other' },
      { key: 'tvGB', color: 'rgb(249, 115, 22)', name: 'TV' },
      { key: 'moviesGB', color: 'rgb(59, 130, 246)', name: 'Movies' }
    ];

    // Calculate cumulative values for each point
    const cumulativeData = filledData.map((d, i) => {
      const safeIndex = typeof i === 'number' && !isNaN(i) ? i : 0;
      const denominator = Math.max(filledData.length - 1, 1);
      const x = padding.left + (safeIndex / denominator) * chartWidth;

      const otherCumulative = (d.otherGB || 0);
      const tvCumulative = otherCumulative + (d.tvGB || 0);
      const moviesCumulative = tvCumulative + (d.moviesGB || 0);

      return {
        x: isNaN(x) ? padding.left : x,
        otherBottom: padding.top + chartHeight,
        otherTop: padding.top + chartHeight - (otherCumulative / maxValue) * chartHeight,
        tvBottom: padding.top + chartHeight - (otherCumulative / maxValue) * chartHeight,
        tvTop: padding.top + chartHeight - (tvCumulative / maxValue) * chartHeight,
        moviesBottom: padding.top + chartHeight - (tvCumulative / maxValue) * chartHeight,
        moviesTop: padding.top + chartHeight - (moviesCumulative / maxValue) * chartHeight,
        data: d
      };
    });

    // Create paths for each library type
    const createStackedAreaPath = (
      points: typeof cumulativeData, 
      getTop: (p: typeof cumulativeData[0]) => number, 
      getBottom: (p: typeof cumulativeData[0]) => number,
      getBottomTop?: (p: typeof cumulativeData[0]) => number // Top of previous layer (for bottom path)
    ) => {
      if (points.length < 2) return '';

      // Top line (forward) - smooth curve
      const topPoints = points.map(p => ({ x: p.x, y: getTop(p), data: p.data, value: 0 }));
      const topPath = createSmoothPath(topPoints);

      // Bottom line - if we have a previous layer, use its top values in reverse
      let bottomPath: string;
      if (getBottomTop) {
        // Create reverse path by going from last to first along previous layer's top
        const lastPoint = points[points.length - 1];
        // Create reverse path by going from last to first
        let reversePath = `L ${lastPoint.x} ${getBottomTop(lastPoint)}`;
        for (let i = points.length - 2; i >= 0; i--) {
          reversePath += ` L ${points[i].x} ${getBottomTop(points[i])}`;
        }
        bottomPath = reversePath;
      } else {
        // For the bottom layer, use horizontal line at chart bottom
        const lastPoint = points[points.length - 1];
        const firstPoint = points[0];
        bottomPath = `L ${lastPoint.x} ${getBottom(lastPoint)} L ${firstPoint.x} ${getBottom(firstPoint)}`;
      }

      // Close the path (Z closes automatically to the start point)
      return `${topPath} ${bottomPath} Z`;
    };

    return libraryTypes.map((lib) => {
      let getTop: (p: typeof cumulativeData[0]) => number;
      let getBottom: (p: typeof cumulativeData[0]) => number;
      let getBottomTop: ((p: typeof cumulativeData[0]) => number) | undefined;

      if (lib.key === 'otherGB') {
        getTop = (p) => p.otherTop;
        getBottom = (p) => p.otherBottom;
        // No previous layer for bottom
        getBottomTop = undefined;
      } else if (lib.key === 'tvGB') {
        getTop = (p) => p.tvTop;
        getBottom = (p) => p.tvBottom;
        // Bottom follows the top of otherGB layer
        getBottomTop = (p) => p.otherTop;
      } else {
        getTop = (p) => p.moviesTop;
        getBottom = (p) => p.moviesBottom;
        // Bottom follows the top of tvGB layer
        getBottomTop = (p) => p.tvTop;
      }

      const path = createStackedAreaPath(cumulativeData, getTop, getBottom, getBottomTop);
      return {
        path,
        color: lib.color,
        name: lib.name,
        gradientId: `stackedGradient-${lib.key}-${color.replace(/[^a-zA-Z0-9]/g, '')}`
      };
    });
  }, [hasStackedData, metric, filledData, padding, chartWidth, chartHeight, maxValue, color]);

  // Format bytes helper
  const formatBytes = (gb: number) => {
    if (gb >= 1000) {
      return (gb / 1024).toFixed(2) + ' TB';
    }
    return gb.toFixed(2) + ' GB';
  };

  // Format date helper - m/dd format
  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    const month = date.getMonth() + 1; // getMonth() returns 0-11
    const day = date.getDate();
    return `${month}/${day.toString().padStart(2, '0')}`;
  };

  if (!data || data.length === 0) {
    return (
      <div className="flex items-center justify-center h-64 text-gray-400">
        <div className="text-center">
          <HardDrive className="h-12 w-12 mx-auto mb-4 text-gray-600" />
          <p>No timeline data available</p>
        </div>
      </div>
    );
  }

  const handleMouseMove = (event: React.MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;

    let closestIndex = 0;
    let closestDistance = Infinity;

    points.forEach((point, index) => {
      const distance = Math.abs(point.x - x);
      if (distance < closestDistance) {
        closestDistance = distance;
        closestIndex = index;
      }
    });

    if (closestDistance < 40) {
      setHoveredPoint(closestIndex);
      setTooltipPosition({ x: event.clientX, y: event.clientY });
    } else {
      setHoveredPoint(null);
      setTooltipPosition(null);
    }
  };

  // Parse color to RGB for gradient
  const getColorRGB = (color: string): string => {
    // Handle hex colors
    if (color.startsWith('#')) {
      const hex = color.slice(1);
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return `rgb(${r}, ${g}, ${b})`;
    }
    // Handle RGB strings directly
    if (color.startsWith('rgb(')) {
      return color;
    }
    // Handle named colors
    if (color === 'plex-orange') return 'rgb(229, 160, 13)'; // #e5a00d
    if (color === 'green-500') return 'rgb(34, 197, 94)'; // #22c55e
    return color;
  };

  const colorRGB = getColorRGB(color);
  const gradientId = `gradient-${metric}-${color.replace(/[^a-zA-Z0-9]/g, '')}`;
  const areaGradientId = `areaGradient-${metric}-${color.replace(/[^a-zA-Z0-9]/g, '')}`;

  return (
    <div ref={containerRef} className="relative w-full">
      <svg
        width={safeWidth}
        height={safeHeight}
        className="w-full h-auto"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => {
          setHoveredPoint(null);
          setTooltipPosition(null);
        }}
      >
        <defs>
          <linearGradient id={areaGradientId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={colorRGB} stopOpacity="0.4" />
            <stop offset="100%" stopColor={colorRGB} stopOpacity="0.05" />
          </linearGradient>
          <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={colorRGB} stopOpacity="0.8" />
            <stop offset="50%" stopColor={colorRGB} stopOpacity="1" />
            <stop offset="100%" stopColor={colorRGB} stopOpacity="0.8" />
          </linearGradient>
          {/* Stacked area gradients */}
          {stackedPaths && stackedPaths.map((stacked) => (
            <linearGradient key={stacked.gradientId} id={stacked.gradientId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor={stacked.color} stopOpacity="0.6" />
              <stop offset="100%" stopColor={stacked.color} stopOpacity="0.2" />
            </linearGradient>
          ))}
        </defs>

        {/* Horizontal grid lines */}
        {[0, 0.25, 0.5, 0.75, 1].map((ratio, i) => (
          <line
            key={i}
            x1={padding.left}
            y1={padding.top + chartHeight * ratio}
            x2={padding.left + chartWidth}
            y2={padding.top + chartHeight * ratio}
            stroke="rgb(55, 65, 81)"
            strokeWidth="1"
            strokeOpacity="0.3"
          />
        ))}

        {/* Y-axis labels */}
        {[0, 0.25, 0.5, 0.75, 1].map((ratio, i) => {
          const value = maxValue * (1 - ratio);
          return (
            <text
              key={i}
              x={padding.left - 20}
              y={padding.top + chartHeight * ratio + 4}
              fill="rgb(156, 163, 175)"
              fontSize="12"
              textAnchor="end"
            >
              {formatBytes(value)}
            </text>
          );
        })}

        {/* Stacked areas for used storage breakdown */}
        {hasStackedData && stackedPaths && stackedPaths.map((stacked) => (
          <path
            key={stacked.name}
            d={stacked.path}
            fill={`url(#${stacked.gradientId})`}
            opacity={isVisible ? 0.7 : 0}
            style={{
              transition: 'opacity 0.5s ease-in'
            }}
          />
        ))}

        {/* Regular area under curve (for free storage or when no stacked data) */}
        {!hasStackedData && (
          <>
            <path
              d={areaPath}
              fill={`url(#${areaGradientId})`}
              opacity={isVisible ? 0.6 : 0}
              style={{
                transition: 'opacity 0.5s ease-in'
              }}
            />
            {/* Main line */}
            <path
              d={pathData}
              fill="none"
              stroke={`url(#${gradientId})`}
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={isVisible ? 1 : 0}
              style={{
                transition: 'opacity 0.5s ease-in'
              }}
            />
          </>
        )}

        {/* Data points (only show for non-stacked charts) */}
        {!hasStackedData && points.map((point, index) => (
          <g key={index}>
            <circle
              cx={point.x}
              cy={point.y}
              r={point.value > 0 ? "4" : "2"}
              fill={point.value > 0 ? colorRGB : "rgb(75, 85, 99)"}
              stroke={point.value > 0 ? "rgb(30, 41, 59)" : "rgb(55, 65, 81)"}
              strokeWidth="2"
              opacity={hoveredPoint === index ? "1" : isVisible ? "0.8" : "0"}
              className="transition-all duration-200 cursor-pointer"
              style={{
                filter: hoveredPoint === index ? `drop-shadow(0 0 8px ${colorRGB})` : "none"
              }}
            />
            {hoveredPoint === index && (
              <>
                <circle
                  cx={point.x}
                  cy={point.y}
                  r="12"
                  fill="none"
                  stroke={colorRGB}
                  strokeWidth="2"
                  opacity="0.4"
                  className="animate-ping"
                />
                <circle
                  cx={point.x}
                  cy={point.y}
                  r="8"
                  fill="none"
                  stroke={colorRGB}
                  strokeWidth="2"
                  opacity="0.6"
                />
              </>
            )}
          </g>
        ))}

        {/* X-axis labels (show every 7 days or so) */}
        {points.filter((_, i) => i % Math.max(1, Math.floor(points.length / 8)) === 0).map((point, index) => {
          // Adjust text anchor for first and last labels to prevent cutoff
          const isFirst = index === 0;
          const isLast = index === points.filter((_, i) => i % Math.max(1, Math.floor(points.length / 8)) === 0).length - 1;
          const textAnchor = isFirst ? 'start' : isLast ? 'end' : 'middle';
          const xOffset = isFirst ? 3 : isLast ? -3 : 0;
          
          return (
            <text
              key={index}
              x={point.x + xOffset}
              y={padding.top + chartHeight + 35}
              fill="rgb(156, 163, 175)"
              fontSize="11"
              textAnchor={textAnchor}
            >
              {formatDate(point.data.date)}
            </text>
          );
        })}
      </svg>

      {/* Tooltip */}
      {hoveredPoint !== null && tooltipPosition && points[hoveredPoint] && (
        <div
          className="fixed z-50 bg-plex-black border border-gray-600 rounded-lg shadow-lg p-3 pointer-events-none"
          style={{
            left: tooltipPosition.x + 10,
            top: tooltipPosition.y - 60,
            transform: tooltipPosition.x > window.innerWidth - 200 ? 'translateX(-100%)' : 'none'
          }}
        >
          <div className="text-white font-semibold">
            {formatBytes(points[hoveredPoint].value)}
          </div>
          <div className="text-gray-400 text-sm">
            {formatDate(points[hoveredPoint].data.date)}
          </div>
          {metric === 'used' && hasStackedData && (
            <div className="text-gray-400 text-xs mt-2 space-y-1">
              {points[hoveredPoint].data.moviesGB !== undefined && points[hoveredPoint].data.moviesGB > 0 && (
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-blue-500"></div>
                  <span>Movies: {formatBytes(points[hoveredPoint].data.moviesGB)}</span>
                </div>
              )}
              {points[hoveredPoint].data.tvGB !== undefined && points[hoveredPoint].data.tvGB > 0 && (
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-orange-500"></div>
                  <span>TV: {formatBytes(points[hoveredPoint].data.tvGB)}</span>
                </div>
              )}
              {points[hoveredPoint].data.otherGB !== undefined && points[hoveredPoint].data.otherGB > 0 && (
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-purple-500"></div>
                  <span>Other: {formatBytes(points[hoveredPoint].data.otherGB)}</span>
                </div>
              )}
              <div className="text-gray-500 text-xs mt-1 pt-1 border-t border-gray-700">
                Free: {formatBytes(points[hoveredPoint].data.freeGB)}
              </div>
            </div>
          )}
          {metric === 'used' && !hasStackedData && (
            <div className="text-gray-500 text-xs mt-1">
              Free: {formatBytes(points[hoveredPoint].data.freeGB)}
            </div>
          )}
          {metric === 'free' && (
            <div className="text-gray-500 text-xs mt-1">
              Used: {formatBytes(points[hoveredPoint].data.usedGB)}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

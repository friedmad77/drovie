import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, TrendingUp, ChevronRight } from '../../../shared/components/ui/icons';
import { Card } from '../../../shared/components/ui/Card';
import { useAuth } from '../../authentication/AuthContext';
import { DevelopmentBadge } from '../../../shared/components/ui/DevelopmentBadge';

interface RequestStats {
  statusBreakdown: Array<{ status: string; count: number }>;
  topGenres: Array<{ genre_id: number; count: number }>;
  monthlyRequests: Array<{ month: string; count: number }>;
  dailyRequests: Array<{ date: string; count: number }>;
}

const GENRE_NAMES: { [key: number]: string } = {
  28: 'Action',
  12: 'Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Science Fiction',
  10770: 'TV Movie',
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
};

interface Props {
  title?: string;
}

export const RequestStats: React.FC<Props> = ({ title = "Your Request Stats" }) => {
  const [stats, setStats] = useState<RequestStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const { user } = useAuth();
  const animationTriggerRef = React.useRef<HTMLDivElement>(null);

  // Intersection Observer to trigger animations when section is visible
  React.useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && entry.intersectionRatio >= 0.3) {
          setIsVisible(true);
          observer.disconnect(); // Only trigger once
        }
      },
      {
        threshold: 0.3, // Trigger when 30% of the section is visible
        rootMargin: '50px 0px' // Start animation slightly before fully visible
      }
    );

    if (animationTriggerRef.current) {
      observer.observe(animationTriggerRef.current);
    }

    return () => observer.disconnect();
  }, [stats]); // Re-observe when stats change

  useEffect(() => {
    const fetchStats = async () => {
      if (!user) {
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        setError(null);
        
        const response = await fetch('/api/movie-requests/stats', {
          headers: {
            'Authorization': `Bearer ${localStorage.getItem('authToken')}`,
          },
        });
        
        if (!response.ok) {
          if (response.status === 401) {
            setError('Please log in to view statistics');
            return;
          }
          throw new Error(`Failed to fetch request statistics: ${response.status}`);
        }
        
        const data: RequestStats = await response.json();
        setStats(data);
      } catch (err) {
        console.error('Error fetching request statistics:', err);
        setError(err instanceof Error ? err.message : 'Failed to load statistics');
      } finally {
        setLoading(false);
      }
    };

    fetchStats();
  }, [user]);

  if (loading) {
    return (
      <div className="shelf-section pr-4 sm:pr-6 lg:pr-8">
          <div className="shelf-sticky-header flex items-center space-x-2 sm:space-x-3">
            <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
              <BarChart3 className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
              <h2 className="text-base sm:text-2xl font-bold text-white truncate">{title}</h2>
              <DevelopmentBadge sectionId="request-stats" />
            </div>
            <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 3 }).map((_, i) => (
              <Card key={i} className="p-6 bg-plex-dark border-gray-700 animate-pulse">
                <div className="h-4 bg-plex-gray rounded mb-4"></div>
                <div className="space-y-2">
                  <div className="h-3 bg-plex-gray rounded"></div>
                  <div className="h-3 bg-plex-gray rounded w-3/4"></div>
                  <div className="h-3 bg-plex-gray rounded w-1/2"></div>
                </div>
              </Card>
            ))}
          </div>
        </div>
    );
  }

  if (error) {
    return (
      <div className="shelf-section pr-4 sm:pr-6 lg:pr-8">
          <div className="shelf-sticky-header flex items-center space-x-2 sm:space-x-3">
            <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
              <BarChart3 className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
              <h2 className="text-base sm:text-2xl font-bold text-white truncate">{title}</h2>
              <DevelopmentBadge sectionId="request-stats" />
            </div>
            <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
          </div>

          <Card className="p-6 bg-red-900/20 border-red-600/30">
            <div className="flex items-center space-x-2 text-red-400">
              <BarChart3 className="h-5 w-5" />
              <span className="text-sm">{error}</span>
            </div>
          </Card>
        </div>
    );
  }

  if (!user) {
    return (
      <div className="shelf-section pr-4 sm:pr-6 lg:pr-8">
          <div className="shelf-sticky-header flex items-center space-x-2 sm:space-x-3">
            <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
              <BarChart3 className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
              <h2 className="text-base sm:text-2xl font-bold text-white truncate">{title}</h2>
              <DevelopmentBadge sectionId="request-stats" />
            </div>
            <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
          </div>

          <Card className="p-8 text-center bg-plex-dark border-gray-700">
            <div className="flex flex-col items-center space-y-3">
              <BarChart3 className="h-12 w-12 text-gray-500" />
              <p className="text-gray-400 text-lg">Please log in to view your statistics</p>
              <p className="text-gray-500 text-sm">
                Sign in to see your personal request analytics and trends
              </p>
            </div>
          </Card>
        </div>
    );
  }

  if (!stats || hasNoRequests(stats)) {
    return (
      <div className="shelf-section pr-4 sm:pr-6 lg:pr-8">
          <div className="shelf-sticky-header flex items-center space-x-2 sm:space-x-3">
            <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
              <BarChart3 className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
              <h2 className="text-base sm:text-2xl font-bold text-white truncate">{title}</h2>
              <DevelopmentBadge sectionId="request-stats" />
            </div>
            <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
          </div>
          <RequestStatsEmpty />
        </div>
    );
  }

  return (
    <div className="shelf-section pr-4 sm:pr-6 lg:pr-8">
        <div className="shelf-sticky-header flex items-center space-x-2 sm:space-x-3">
          <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
            <BarChart3 className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
            <h2 className="text-base sm:text-2xl font-bold text-white truncate">{title}</h2>
          </div>
          <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
        </div>
      
      <div ref={animationTriggerRef} className="flex flex-col lg:flex-row gap-6">
        {/* Top Genres - 25% width on large screens */}
        <div className="lg:w-1/4 flex-shrink-0">
          <Card className="p-6 bg-plex-dark border-gray-700 h-full">
            <div className="flex items-center space-x-2 mb-4">
              <BarChart3 className="h-5 w-5 text-plex-orange" />
              <h3 className="text-lg font-semibold text-white">Popular Genres</h3>
            </div>
            <div className="space-y-2">
              {stats.topGenres.slice(0, 5).map((genre, index) => {
                const genreName = GENRE_NAMES[genre.genre_id] || `Genre ${genre.genre_id}`;
                const maxCount = Math.max(...stats.topGenres.map(g => g.count));
                const percentage = maxCount > 0 ? (genre.count / maxCount) * 100 : 0;
                
                return (
                  <div 
                    key={genre.genre_id} 
                    className={`space-y-1 ${isVisible ? 'opacity-100 animate-fadeInUp' : 'opacity-0'}`}
                    style={{ 
                      animationDelay: isVisible ? `${index * 150}ms` : '0ms',
                      animationFillMode: 'forwards'
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-gray-300 text-sm">{genreName}</span>
                      <span className="text-white font-semibold">{genre.count}</span>
                    </div>
                    <div className="w-full bg-gray-700 rounded-full h-2 overflow-hidden">
                      <div 
                        className={`bg-plex-orange h-2 rounded-full transition-all duration-1000 ease-out hover:shadow-lg hover:shadow-plex-orange/30 ${isVisible ? 'animate-slideInRight' : ''}`}
                        style={{ 
                          width: `${percentage}%`,
                          animationDelay: isVisible ? `${(index * 150) + 300}ms` : '0ms',
                          animationFillMode: 'forwards'
                        }}
                      ></div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>

        {/* Daily Activity Chart - 75% width on large screens */}
        {stats.dailyRequests && stats.dailyRequests.length > 0 && (
          <div className="lg:w-3/4 flex-grow">
            <Card className="p-6 bg-plex-dark border-gray-700 h-full">
              <div className="flex items-center space-x-2 mb-6">
                <TrendingUp className="h-5 w-5 text-plex-orange" />
                <h3 className="text-lg font-semibold text-white">Daily Activity (Last 90 Days)</h3>
                <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/20 to-transparent ml-4"></div>
              </div>
              
              <DailyActivityChart data={stats.dailyRequests} isVisible={isVisible} />
            </Card>
          </div>
        )}
      </div>
    </div>
  );
};

/** Nothing requested yet: no statuses, no genres, no day with a request. */
const hasNoRequests = (stats: RequestStats): boolean =>
  (stats.statusBreakdown ?? []).every(s => Number(s.count) === 0)
  && (stats.topGenres ?? []).length === 0
  && (stats.dailyRequests ?? []).every(d => Number(d.count) === 0);

// Ghosted stand-ins for the real cards, so the empty state previews what fills in.
const PREVIEW_GENRES = [
  { name: 'Action', width: '100%' },
  { name: 'Comedy', width: '72%' },
  { name: 'Drama', width: '55%' },
  { name: 'Science Fiction', width: '38%' },
];
const PREVIEW_LINE = 'M0 70 C40 66 60 40 100 44 S170 72 210 52 S280 18 320 30 S390 62 430 40 S500 12 540 22 S610 48 650 36 S720 20 760 26 L800 24';

/**
 * Empty state (no requests yet): the two real cards drawn faintly behind a
 * short explanation and a way to go find something, so a new user sees what
 * this section becomes rather than an empty box.
 */
const RequestStatsEmpty: React.FC = () => (
  <div data-testid="request-stats-empty" className="relative">
    <div aria-hidden="true" className="flex flex-col lg:flex-row gap-6 min-h-[18rem] opacity-30 pointer-events-none select-none">
      <div className="lg:w-1/4 flex-shrink-0">
        <Card className="p-6 bg-plex-dark border-gray-700 h-full">
          <div className="flex items-center space-x-2 mb-4">
            <BarChart3 className="h-5 w-5 text-gray-500" />
            <span className="text-lg font-semibold text-gray-400">Popular Genres</span>
          </div>
          <div className="space-y-3">
            {PREVIEW_GENRES.map(g => (
              <div key={g.name} className="space-y-1">
                <span className="text-gray-500 text-sm">{g.name}</span>
                <div className="w-full bg-gray-700 rounded-full h-2">
                  <div className="bg-gray-500 h-2 rounded-full" style={{ width: g.width }} />
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
      <div className="hidden md:block lg:w-3/4 flex-grow">
        <Card className="p-6 bg-plex-dark border-gray-700 h-full">
          <div className="flex items-center space-x-2 mb-6">
            <TrendingUp className="h-5 w-5 text-gray-500" />
            <span className="text-lg font-semibold text-gray-400">Daily Activity (Last 90 Days)</span>
          </div>
          <svg viewBox="0 0 800 90" preserveAspectRatio="none" className="w-full h-32">
            {[10, 40, 70].map(y => (
              <line key={y} x1="0" y1={y} x2="800" y2={y} stroke="rgb(75, 85, 99)" strokeWidth="1" />
            ))}
            <path d={PREVIEW_LINE} fill="none" stroke="rgb(156, 163, 175)" strokeWidth="3" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
        </Card>
      </div>
    </div>
    <div className="absolute inset-0 flex items-center justify-center p-4">
      <div className="max-w-sm rounded-xl border border-white/10 bg-plex-black/85 backdrop-blur-sm px-6 py-5 text-center shadow-xl">
        <BarChart3 className="h-8 w-8 mx-auto mb-3 text-plex-orange" />
        <p className="text-white font-semibold">No requests yet</p>
        <p className="mt-1 text-sm text-gray-400">
          Request a movie or show and this fills in with your favorite genres and a 90-day activity chart.
        </p>
        <Link
          to="/discover"
          className="mt-4 inline-flex items-center gap-1 rounded-lg border border-plex-orange/60 px-3 py-1.5 text-sm font-semibold text-plex-orange hover:bg-plex-orange/10"
        >
          Find something to request <ChevronRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  </div>
);
RequestStatsEmpty.displayName = 'RequestStatsEmpty';

// Interactive Daily Activity Chart Component
interface DailyActivityChartProps {
  data: Array<{ date: string; count: number }>;
  isVisible: boolean;
}

const DailyActivityChart: React.FC<DailyActivityChartProps> = ({ data, isVisible }) => {
  const [hoveredPoint, setHoveredPoint] = React.useState<number | null>(null);
  const [tooltipPosition, setTooltipPosition] = React.useState<{ x: number; y: number } | null>(null);
  const [dimensions, setDimensions] = React.useState({ width: 800, height: 200 });
  const containerRef = React.useRef<HTMLDivElement>(null);

  // Update dimensions when container resizes
  React.useEffect(() => {
    const updateDimensions = () => {
      if (containerRef.current) {
        const containerWidth = containerRef.current.offsetWidth;
        // Maintain aspect ratio but ensure minimum width for readability
        const width = Math.max(containerWidth, 300);
        const height = Math.max(200, Math.min(300, width * 0.25)); // 4:1 aspect ratio, capped at 300px height
        setDimensions({ width, height });
      }
    };

    updateDimensions();
    window.addEventListener('resize', updateDimensions);
    return () => window.removeEventListener('resize', updateDimensions);
  }, []);

  // Fill in missing days with 0 counts for smooth line
  const fillMissingDays = (data: Array<{ date: string; count: number }>) => {
    if (data.length === 0) return [];

    const startDate = new Date(data[0].date);
    const endDate = new Date(data[data.length - 1].date);

    // Validate dates
    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
      console.warn('Invalid dates in chart data, returning empty array');
      return [];
    }

    const filledData: Array<{ date: string; count: number }> = [];

    const dataMap = new Map(data.map(d => {
      const safeCount = typeof d.count === 'number' && !isNaN(d.count) ? d.count : 0;
      return [d.date.split('T')[0], safeCount];
    }));

    for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
      const dateStr = d.toISOString().split('T')[0];
      filledData.push({
        date: dateStr,
        count: dataMap.get(dateStr) || 0
      });
    }

    return filledData;
  };

  const filledData = React.useMemo(() =>
    data && data.length > 0 ? fillMissingDays(data) : [],
    [data]
  );
  const maxCount = filledData.length > 0 ? Math.max(...filledData.map(d => {
    const count = typeof d.count === 'number' && !isNaN(d.count) ? d.count : 0;
    return Math.max(0, count);
  }), 1) : 1;
  
  // Responsive chart dimensions with NaN safety
  const safeWidth = typeof dimensions.width === 'number' && !isNaN(dimensions.width) && dimensions.width > 0 ? dimensions.width : 800;
  const safeHeight = typeof dimensions.height === 'number' && !isNaN(dimensions.height) && dimensions.height > 0 ? dimensions.height : 200;

  const padding = {
    top: 20,
    right: Math.max(20, safeWidth * 0.02),
    bottom: 40,
    left: Math.max(40, safeWidth * 0.05)
  };
  const chartWidth = Math.max(1, safeWidth - padding.left - padding.right);
  const chartHeight = Math.max(1, safeHeight - padding.top - padding.bottom);

  // Calculate points for the line
  const points = React.useMemo(() => filledData.length > 0 ? filledData.map((d, i) => {
    const safeCount = typeof d.count === 'number' && !isNaN(d.count) ? d.count : 0;
    const safeIndex = typeof i === 'number' && !isNaN(i) ? i : 0;
    const denominator = Math.max(filledData.length - 1, 1);

    const x = padding.left + (safeIndex / denominator) * chartWidth;
    const y = padding.top + chartHeight - (safeCount / maxCount) * chartHeight;

    return {
      x: isNaN(x) ? padding.left : x,
      y: isNaN(y) ? padding.top + chartHeight : y,
      data: d
    };
  }) : [], [filledData, padding.left, chartWidth, padding.top, chartHeight, maxCount]);

  // Create smooth path
  const createSmoothPath = (chartPoints: Array<{ x: number; y: number; data: { date: string; count: number } }>) => {
    if (chartPoints.length < 2) return '';

    // Validate first point coordinates
    const startX = typeof chartPoints[0].x === 'number' && !isNaN(chartPoints[0].x) ? chartPoints[0].x : padding.left;
    const startY = typeof chartPoints[0].y === 'number' && !isNaN(chartPoints[0].y) ? chartPoints[0].y : padding.top + chartHeight;

    let path = `M ${startX} ${startY}`;

    for (let i = 1; i < chartPoints.length; i++) {
      const prev = chartPoints[i - 1];
      const curr = chartPoints[i];
      const next = chartPoints[i + 1];

      // Validate coordinates before using them
      const safeCurrentX = typeof curr.x === 'number' && !isNaN(curr.x) ? curr.x : padding.left;
      const safeCurrentY = typeof curr.y === 'number' && !isNaN(curr.y) ? curr.y : padding.top + chartHeight;
      const safePrevX = typeof prev.x === 'number' && !isNaN(prev.x) ? prev.x : padding.left;
      const safePrevY = typeof prev.y === 'number' && !isNaN(prev.y) ? prev.y : padding.top + chartHeight;

      if (i === 1) {
        // First curve
        const cp1x = safePrevX + (safeCurrentX - safePrevX) * 0.3;
        const cp1y = safePrevY;
        const cp2x = safeCurrentX - (safeCurrentX - safePrevX) * 0.3;
        const cp2y = safeCurrentY;

        // Validate control points
        const safeCP1X = typeof cp1x === 'number' && !isNaN(cp1x) ? cp1x : safePrevX;
        const safeCP1Y = typeof cp1y === 'number' && !isNaN(cp1y) ? cp1y : safePrevY;
        const safeCP2X = typeof cp2x === 'number' && !isNaN(cp2x) ? cp2x : safeCurrentX;
        const safeCP2Y = typeof cp2y === 'number' && !isNaN(cp2y) ? cp2y : safeCurrentY;

        path += ` C ${safeCP1X} ${safeCP1Y}, ${safeCP2X} ${safeCP2Y}, ${safeCurrentX} ${safeCurrentY}`;
      } else if (i === chartPoints.length - 1) {
        // Last curve
        const cp1x = safePrevX + (safeCurrentX - safePrevX) * 0.3;
        const cp1y = safePrevY;
        const cp2x = safeCurrentX - (safeCurrentX - safePrevX) * 0.3;
        const cp2y = safeCurrentY;

        // Validate control points
        const safeCP1X = typeof cp1x === 'number' && !isNaN(cp1x) ? cp1x : safePrevX;
        const safeCP1Y = typeof cp1y === 'number' && !isNaN(cp1y) ? cp1y : safePrevY;
        const safeCP2X = typeof cp2x === 'number' && !isNaN(cp2x) ? cp2x : safeCurrentX;
        const safeCP2Y = typeof cp2y === 'number' && !isNaN(cp2y) ? cp2y : safeCurrentY;

        path += ` C ${safeCP1X} ${safeCP1Y}, ${safeCP2X} ${safeCP2Y}, ${safeCurrentX} ${safeCurrentY}`;
      } else {
        // Middle curves with smoother transitions
        const safeNextX = next && typeof next.x === 'number' && !isNaN(next.x) ? next.x : safeCurrentX;
        const safeNextY = next && typeof next.y === 'number' && !isNaN(next.y) ? next.y : safeCurrentY;

        const cp1x = safePrevX + (safeCurrentX - safePrevX) * 0.5;
        const cp1y = safePrevY + (safeCurrentY - safePrevY) * 0.5;
        const cp2x = safeCurrentX - (safeNextX - safePrevX) * 0.1;
        const cp2y = safeCurrentY - (safeNextY - safePrevY) * 0.1;

        // Validate control points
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
  
  // Calculate approximate path length for animation
  const pathLength = React.useMemo(() => {
    if (points.length < 2) return 0;
    let length = 0;
    for (let i = 1; i < points.length; i++) {
      const dx = points[i].x - points[i-1].x;
      const dy = points[i].y - points[i-1].y;
      const segmentLength = Math.sqrt(dx * dx + dy * dy);
      if (!isNaN(segmentLength) && isFinite(segmentLength)) {
        length += segmentLength;
      }
    }
    return isNaN(length) || !isFinite(length) ? 0 : length;
  }, [points]);
  
  // Create gradient area under the curve
  const areaPath = points.length > 0 && pathData ? (() => {
    const lastPoint = points[points.length - 1];
    const safeLastX = typeof lastPoint.x === 'number' && !isNaN(lastPoint.x) ? lastPoint.x : padding.left;
    const safeBottomY = padding.top + chartHeight;
    return pathData + ` L ${safeLastX} ${safeBottomY} L ${padding.left} ${safeBottomY} Z`;
  })() : '';

  if (!data || data.length === 0) {
    return (
      <div className="flex items-center justify-center h-64 text-gray-400">
        <div className="text-center">
          <BarChart3 className="h-12 w-12 mx-auto mb-4 text-gray-600" />
          <p>No daily activity data available</p>
        </div>
      </div>
    );
  }

  const handleMouseMove = (event: React.MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    
    // Find closest point
    let closestIndex = 0;
    let closestDistance = Infinity;
    
    points.forEach((point, index) => {
      const distance = Math.abs(point.x - x);
      if (distance < closestDistance) {
        closestDistance = distance;
        closestIndex = index;
      }
    });
    
    if (closestDistance < 30) { // 30px threshold
      setHoveredPoint(closestIndex);
      setTooltipPosition({ x: event.clientX, y: event.clientY });
    } else {
      setHoveredPoint(null);
      setTooltipPosition(null);
    }
  };

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString('en-US', { 
      month: 'short', 
      day: 'numeric' 
    });
  };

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
          {/* Grid lines */}
          <defs>
            <linearGradient id="areaGradient" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="rgb(249, 115, 22)" stopOpacity="0.3" />
              <stop offset="100%" stopColor="rgb(249, 115, 22)" stopOpacity="0.05" />
            </linearGradient>
            <linearGradient id="lineGradient" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="rgb(249, 115, 22)" stopOpacity="0.8" />
              <stop offset="50%" stopColor="rgb(249, 115, 22)" stopOpacity="1" />
              <stop offset="100%" stopColor="rgb(249, 115, 22)" stopOpacity="0.8" />
            </linearGradient>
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
            const value = Math.round(maxCount * (1 - ratio));
            return (
              <text
                key={i}
                x={padding.left - 10}
                y={padding.top + chartHeight * ratio + 4}
                fill="rgb(156, 163, 175)"
                fontSize="12"
                textAnchor="end"
              >
                {value}
              </text>
            );
          })}
          
          {/* Area under curve */}
          <path
            d={areaPath}
            fill="url(#areaGradient)"
            opacity="0.6"
            style={{
              animation: isVisible ? 'fillArea 2s ease-out 0.5s forwards' : 'none',
              opacity: 0
            }}
          />
          
          {/* Main line */}
          <path
            d={pathData}
            fill="none"
            stroke="url(#lineGradient)"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={pathLength}
            strokeDashoffset={pathLength}
            style={{
              animation: isVisible ? 'drawLine 2s ease-out forwards' : 'none'
            }}
          />
          
          {/* Data points */}
          {points.map((point, index) => (
            <g key={index}>
              <circle
                cx={point.x}
                cy={point.y}
                r={point.data.count > 0 ? "4" : "2"}
                fill={point.data.count > 0 ? "rgb(249, 115, 22)" : "rgb(75, 85, 99)"}
                stroke={point.data.count > 0 ? "rgb(30, 41, 59)" : "rgb(55, 65, 81)"}
                strokeWidth="2"
                opacity={hoveredPoint === index ? "1" : "0.8"}
                className="transition-all duration-200 cursor-pointer"
                style={{
                  filter: hoveredPoint === index ? "drop-shadow(0 0 8px rgb(249, 115, 22))" : "none",
                  opacity: isVisible ? '0.8' : '0',
                  transition: isVisible ? 'opacity 0.3s ease-out 2.5s' : 'none'
                }}
                onMouseEnter={() => setHoveredPoint(index)}
                onMouseLeave={() => setHoveredPoint(null)}
              />
              {hoveredPoint === index && (
                <circle
                  cx={point.x}
                  cy={point.y}
                  r="12"
                  fill="none"
                  stroke="rgb(249, 115, 22)"
                  strokeWidth="2"
                  opacity="0.4"
                  style={{
                    animation: isVisible ? 'ripple 0.6s ease-out forwards' : 'none'
                  }}
                />
              )}
              {hoveredPoint === index && (
                <circle
                  cx={point.x}
                  cy={point.y}
                  r="8"
                  fill="none"
                  stroke="rgb(249, 115, 22)"
                  strokeWidth="2"
                  opacity="0.6"
                  className="animate-pulse"
                />
              )}
            </g>
          ))}
          
          {/* X-axis labels (show every 7 days or so) */}
          {points.filter((_, i) => i % Math.max(1, Math.floor(points.length / 8)) === 0).map((point, index) => (
            <text
              key={index}
              x={point.x}
              y={padding.top + chartHeight + 20}
              fill="rgb(156, 163, 175)"
              fontSize="12"
              textAnchor="middle"
            >
              {formatDate(point.data.date)}
            </text>
          ))}
        </svg>
        
        {/* Tooltip */}
        {hoveredPoint !== null && tooltipPosition && (
          <div
            className="fixed z-50 bg-plex-black border border-gray-600 rounded-lg shadow-lg p-3 pointer-events-none"
            style={{
              left: tooltipPosition.x + 10,
              top: tooltipPosition.y - 60,
              transform: tooltipPosition.x > window.innerWidth - 200 ? 'translateX(-100%)' : 'none'
            }}
          >
            <div className="text-white font-semibold">
              {points[hoveredPoint].data.count} request{points[hoveredPoint].data.count !== 1 ? 's' : ''}
            </div>
            <div className="text-gray-400 text-sm">
              {formatDate(points[hoveredPoint].data.date)}
            </div>
          </div>
        )}
    </div>
  );
};
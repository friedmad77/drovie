import React, { useState, useMemo, useRef, useLayoutEffect, useEffect, useCallback } from 'react';
import { PosterData } from '../hooks/useLoginPosters';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';

interface LoginPosterRowProps {
  posters: PosterData[];
  rowIndex: number;
  direction: 'left' | 'right';
  isExiting?: boolean;
  onExitComplete?: () => void;
}

interface ExitData {
  frozenX: number;
  visibleIndices: number[];
  posterTotalWidth: number;
  visibleContainerWidth: number;
}

// Configuration for acceleration phase
const ACCELERATION_DURATION_MS = 400; // How long to accelerate before exit (shorter with exponential)
const INITIAL_SPEED = 6; // Multiplier of base speed at start (6x normal scroll speed)
const FINAL_SPEED = 12; // Multiplier of base speed at end of acceleration

/**
 * A single row of animated sliding posters
 * On exit: removes off-screen posters, then slides visible ones off
 */
export const LoginPosterRow: React.FC<LoginPosterRowProps> = ({
  posters,
  rowIndex,
  direction,
  isExiting = false,
  onExitComplete
}) => {
  const [loadedPosters, setLoadedPosters] = useState<Set<number>>(new Set());
  const reducedMotion = useReducedMotion();
  const innerRef = useRef<HTMLDivElement>(null);

  // Exit animation phases: idle → accelerating → frozen → sliding
  const [exitPhase, setExitPhase] = useState<'idle' | 'accelerating' | 'frozen' | 'sliding'>('idle');
  const [exitData, setExitData] = useState<ExitData | null>(null);

  // Acceleration animation state
  const [accelX, setAccelX] = useState<number>(0);
  const accelStartTimeRef = useRef<number>(0);
  const accelStartXRef = useRef<number>(0);
  const baseSpeedRef = useRef<number>(0); // pixels per ms at 1x speed
  const singleSetWidthRef = useRef<number>(0); // width of one set of posters for wrapping

  // Duplicate posters for seamless infinite loop
  const duplicatedPosters = useMemo(() => [...posters, ...posters], [posters]);

  // Phase 0: Start acceleration when isExiting becomes true
  useLayoutEffect(() => {
    if (isExiting && exitPhase === 'idle' && innerRef.current) {
      const container = innerRef.current;
      const containerStyle = window.getComputedStyle(container);
      const posterItems = container.querySelectorAll('.login-poster-item');

      if (posterItems.length === 0) return;

      // Get current transform position
      const matrix = new DOMMatrix(containerStyle.transform);
      const currentX = matrix.m41;

      // Get poster dimensions to calculate total width for looping
      const firstPoster = posterItems[0] as HTMLElement;
      const posterWidth = firstPoster.offsetWidth;
      const gap = parseFloat(containerStyle.gap) || 12;
      const posterTotalWidth = posterWidth + gap;
      const totalContentWidth = posters.length * posterTotalWidth;

      // Calculate base speed from CSS animation duration
      // Desktop: 60s, Mobile: 30s for full cycle (translateX(0) to translateX(-50%))
      const isDesktop = window.innerWidth >= 769;
      const animationDurationMs = (isDesktop ? 60 : 30) * 1000;
      // The animation moves 50% of content width (since posters are duplicated)
      const baseSpeed = totalContentWidth / animationDurationMs; // pixels per ms

      // Store starting values for acceleration (time is set on first animation frame)
      accelStartXRef.current = currentX;
      baseSpeedRef.current = baseSpeed;
      singleSetWidthRef.current = totalContentWidth;
      setAccelX(currentX);
      setExitPhase('accelerating');
    }
  }, [isExiting, exitPhase, posters.length]);

  // Phase 0.5: Run acceleration animation with requestAnimationFrame
  useEffect(() => {
    if (exitPhase !== 'accelerating') return;

    let rafId: number;
    let animationStarted = false;

    const animate = (now: number) => {
      // Set start time on first frame to avoid timing gaps
      if (!animationStarted) {
        accelStartTimeRef.current = now;
        animationStarted = true;
      }

      const elapsed = now - accelStartTimeRef.current;

      // Calculate position using exponential speed function
      // Speed increases exponentially: v(t) = v0 * e^(k*t) where k = ln(vf/v0) / T
      // Position: integral of v(t) = (v0/k) * (e^(k*t) - 1)
      const v0 = INITIAL_SPEED * baseSpeedRef.current;
      const vf = FINAL_SPEED * baseSpeedRef.current;
      const T = ACCELERATION_DURATION_MS;
      const t = Math.min(elapsed, T); // Clamp to max duration

      // Exponential growth rate
      const k = Math.log(vf / v0) / T;

      // Distance traveled with exponentially increasing speed
      const distance = (v0 / k) * (Math.exp(k * t) - 1);

      // Apply direction (left = negative X movement, right = positive)
      let newX = direction === 'left'
        ? accelStartXRef.current - distance
        : accelStartXRef.current + distance;

      // Wrap position to stay within the seamless loop range
      // This prevents visual glitches and ensures proper visible poster calculation
      const singleSetWidth = singleSetWidthRef.current;
      if (direction === 'left') {
        // Normalize to range [0, -singleSetWidth]
        newX = newX % singleSetWidth;
        if (newX > 0) newX -= singleSetWidth;
      } else {
        // Normalize to range [-singleSetWidth, 0]
        // Right-scrolling rows move toward positive X during acceleration,
        // so we must handle both positive and too-negative values
        newX = newX % singleSetWidth;
        if (newX > 0) newX -= singleSetWidth;
        else if (newX < -singleSetWidth) newX += singleSetWidth;
      }

      setAccelX(newX);

      if (elapsed >= ACCELERATION_DURATION_MS) {
        // Acceleration complete, move to frozen phase
        setExitPhase('frozen');
        return;
      }

      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafId);
  }, [exitPhase, direction]);

  // Phase 1: Capture position, calculate visible posters, freeze
  useLayoutEffect(() => {
    if (exitPhase === 'frozen' && innerRef.current && !exitData) {
      const container = innerRef.current;
      const posterItems = container.querySelectorAll('.login-poster-item');

      if (posterItems.length === 0) return;

      // Get actual poster dimensions from DOM
      const firstPoster = posterItems[0] as HTMLElement;
      const posterWidth = firstPoster.offsetWidth;

      // Calculate gap from CSS (check computed style of container)
      const containerStyle = window.getComputedStyle(container);
      const gap = parseFloat(containerStyle.gap) || 12;
      const posterTotalWidth = posterWidth + gap;

      // Single set width (posters are duplicated for seamless loop)
      const singleSetWidth = posters.length * posterTotalWidth;

      // Normalize position to handle wrap-around from acceleration
      // The duplicated posters create a seamless loop, so we need to find
      // the equivalent position within the visible range
      let normalizedX = accelX;

      // For left scrolling: X goes from 0 to -singleSetWidth (the loop point)
      // For right scrolling: X goes from -singleSetWidth to 0
      // After fast scrolling, we may have gone past these bounds multiple times
      if (direction === 'left') {
        // Normalize to range [0, -singleSetWidth]
        normalizedX = normalizedX % singleSetWidth;
        if (normalizedX > 0) normalizedX -= singleSetWidth;
      } else {
        // Normalize to range [-singleSetWidth, 0]
        // Right-scrolling rows can have positive values after acceleration
        normalizedX = normalizedX % singleSetWidth;
        if (normalizedX > 0) normalizedX -= singleSetWidth;
        else if (normalizedX < -singleSetWidth) normalizedX += singleSetWidth;
      }

      const currentX = normalizedX;

      // Calculate which posters are visible
      const viewportWidth = window.innerWidth;
      const buffer = posterTotalWidth; // One poster buffer on each side

      // Visible range in container coordinates
      const visibleStart = -currentX - buffer;
      const visibleEnd = -currentX + viewportWidth + buffer;

      const visibleIndices: number[] = [];
      for (let i = 0; i < duplicatedPosters.length; i++) {
        const posterLeft = i * posterTotalWidth;
        const posterRight = posterLeft + posterWidth;
        if (posterRight >= visibleStart && posterLeft <= visibleEnd) {
          visibleIndices.push(i);
        }
      }

      // Calculate the width of just the visible posters
      const visibleContainerWidth = visibleIndices.length * posterTotalWidth;

      // Calculate adjusted X so visible posters appear in same screen position
      // First visible poster was at: currentX + (firstVisibleIndex * posterTotalWidth)
      // After filtering, first visible poster will be at container position 0
      // So we need: adjustedX + 0 = currentX + (firstVisibleIndex * posterTotalWidth)
      const firstVisibleIndex = visibleIndices[0] || 0;
      const adjustedX = currentX + (firstVisibleIndex * posterTotalWidth);

      setExitData({
        frozenX: adjustedX,
        visibleIndices,
        posterTotalWidth,
        visibleContainerWidth,
      });
    }
  }, [exitPhase, accelX, duplicatedPosters.length, exitData, direction, posters.length]);

  // Phase 2: Start the slide transition (after exitData is set)
  useEffect(() => {
    if (exitPhase === 'frozen' && exitData) {
      const rafId = requestAnimationFrame(() => {
        setExitPhase('sliding');
      });
      return () => cancelAnimationFrame(rafId);
    }
  }, [exitPhase, exitData]);

  // Row positioning
  const rowPositions = [
    { top: '0%', rotateX: 10, height: '30%' },
    { top: '24%', rotateX: 6, height: '30%' },
    { top: '48%', rotateX: 3, height: '30%' },
    { top: '72%', rotateX: 0, height: '30%' }
  ];
  const position = rowPositions[rowIndex] || rowPositions[0];

  const handleImageLoad = useCallback((tmdbId: number) => {
    setLoadedPosters(prev => new Set(prev).add(tmdbId));
  }, []);

  const getPosterUrl = (posterPath: string) => {
    return `https://image.tmdb.org/t/p/w342${posterPath}`;
  };

  // Determine which posters to render
  const postersToRender = useMemo(() => {
    if (exitData && exitPhase !== 'idle') {
      // During exit, only render visible posters
      return exitData.visibleIndices.map(i => ({
        poster: duplicatedPosters[i],
        originalIndex: i,
      }));
    }
    // Normal: render all duplicated posters
    return duplicatedPosters.map((poster, i) => ({
      poster,
      originalIndex: i,
    }));
  }, [duplicatedPosters, exitData, exitPhase]);

  // Build inline styles based on exit phase
  const getInnerStyles = (): React.CSSProperties => {
    if (exitPhase === 'accelerating') {
      // During acceleration, use JS-controlled position
      return {
        animation: 'none',
        transform: `translateX(${accelX}px)`,
      };
    }

    if (exitPhase === 'frozen' && exitData) {
      return {
        animation: 'none',
        transform: `translateX(${exitData.frozenX}px)`,
      };
    }

    if (exitPhase === 'sliding' && exitData) {
      // Calculate consistent exit distance for all rows
      // Move by viewport width + visible content width to ensure complete exit
      const viewportWidth = window.innerWidth;
      const exitDistance = viewportWidth + exitData.visibleContainerWidth;

      // All rows travel the same distance, just in opposite directions
      const targetX = direction === 'left'
        ? exitData.frozenX - exitDistance
        : exitData.frozenX + exitDistance;

      return {
        animation: 'none',
        transform: `translateX(${targetX}px)`,
        transition: 'transform 0.4s ease-in',
      };
    }

    return {
      animationDuration: reducedMotion ? '300s' : undefined,
    };
  };

  const getAnimationClass = () => {
    if (exitPhase !== 'idle') return '';
    return direction === 'left' ? 'animate-poster-slide-left' : 'animate-poster-slide-right';
  };

  return (
    <div
      className="login-poster-row absolute w-full overflow-visible"
      style={{
        top: position.top,
        height: position.height,
        transform: `rotateX(${position.rotateX}deg)`,
        transformOrigin: 'center center'
      }}
    >
      <div
        ref={innerRef}
        className={`login-poster-row-inner ${getAnimationClass()}`}
        style={getInnerStyles()}
        onTransitionEnd={(e) => {
          if (exitPhase === 'sliding' && e.propertyName === 'transform' && onExitComplete) {
            onExitComplete();
          }
        }}
      >
        {postersToRender.map(({ poster, originalIndex }) => {
          const uniqueKey = `${poster.tmdb_id}-${originalIndex}`;
          const isLoaded = loadedPosters.has(poster.tmdb_id);

          return (
            <div
              key={uniqueKey}
              className={`login-poster-item ${isLoaded ? 'opacity-100' : 'opacity-0'}`}
              style={{ height: '100%' }}
            >
              <img
                src={getPosterUrl(poster.poster_path)}
                alt={poster.title}
                loading="lazy"
                onLoad={() => handleImageLoad(poster.tmdb_id)}
                draggable={false}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
};

LoginPosterRow.displayName = 'LoginPosterRow';

export default LoginPosterRow;

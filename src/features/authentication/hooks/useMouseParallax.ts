import { useState, useEffect, useCallback } from 'react';

interface ParallaxOffset {
  x: number;
  y: number;
}

interface UseMouseParallaxReturn {
  parallaxOffset: ParallaxOffset;
}

/**
 * Hook to track mouse position and calculate parallax offset
 * Creates a subtle movement effect (1-2% of viewport) that responds to cursor position
 *
 * @param intensity - Movement intensity (0.01 = 1%, 0.02 = 2% of distance from center)
 */
export const useMouseParallax = (intensity: number = 0.02): UseMouseParallaxReturn => {
  const [offset, setOffset] = useState<ParallaxOffset>({ x: 0, y: 0 });

  const handleMouseMove = useCallback((e: MouseEvent) => {
    const centerX = window.innerWidth / 2;
    const centerY = window.innerHeight / 2;

    // Calculate offset from center, scaled by intensity
    const deltaX = (e.clientX - centerX) * intensity;
    const deltaY = (e.clientY - centerY) * intensity;

    setOffset({ x: deltaX, y: deltaY });
  }, [intensity]);

  useEffect(() => {
    // Only add listener on non-touch devices
    const isTouchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0;

    if (!isTouchDevice) {
      window.addEventListener('mousemove', handleMouseMove, { passive: true });

      return () => {
        window.removeEventListener('mousemove', handleMouseMove);
      };
    }
  }, [handleMouseMove]);

  return { parallaxOffset: offset };
};

export default useMouseParallax;

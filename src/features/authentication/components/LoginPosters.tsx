import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useLoginPosters } from '../hooks/useLoginPosters';
import LoginPosterRow from './LoginPosterRow';

interface LoginPostersProps {
  className?: string;
  isExiting?: boolean;
  onExitComplete?: () => void;
  onPostersOffScreen?: () => void; // Called when all poster rows have slid off screen
}

// How long to wait before redirecting when there are no posters to slide off.
// Matches the modal exit animation.
const NO_POSTER_EXIT_MS = 600;

/**
 * Animated poster background for the login page
 * Features:
 * - 4 rows of sliding movie/TV posters
 * - Diagonal cascade with CSS 3D perspective
 * - Vignette + desaturation visual treatment
 */
export const LoginPosters: React.FC<LoginPostersProps> = ({ className = '', isExiting = false, onExitComplete, onPostersOffScreen }) => {
  const { posterRows, loading, error } = useLoginPosters();
  const [isFading, setIsFading] = useState(false);
  const completedRowsRef = useRef(0);

  // Called when each row's exit animation completes (slide off screen)
  const handleRowExitComplete = useCallback(() => {
    completedRowsRef.current += 1;

    // Only trigger fade when ALL rows have finished sliding off
    if (completedRowsRef.current >= posterRows.length) {
      // Notify parent that posters are off screen (for modal fade timing)
      if (onPostersOffScreen) {
        onPostersOffScreen();
      }
      setIsFading(true);
    }
  }, [onPostersOffScreen, posterRows.length]);

  // Called when the fade animation completes
  const handleFadeComplete = useCallback(() => {
    if (onExitComplete) {
      onExitComplete();
    }
  }, [onExitComplete]);

  // With no posters on screen (still loading, failed, or a new server with no
  // requests yet) there is no slide-off animation to wait for, so finish the
  // exit on a timer. Otherwise sign-in would never redirect.
  const hasPosters = !loading && !error && posterRows.length > 0;
  useEffect(() => {
    if (!isExiting || hasPosters) return;
    const timer = setTimeout(() => {
      onPostersOffScreen?.();
      onExitComplete?.();
    }, NO_POSTER_EXIT_MS);
    return () => clearTimeout(timer);
  }, [isExiting, hasPosters, onPostersOffScreen, onExitComplete]);

  // Loading state - show dark background while fetching
  if (loading) {
    return <div className="absolute inset-0 bg-plex-black" />;
  }

  // Failed, or a new server with no posters yet: show the brand gradient
  // instead of a flat black screen. It sits above the Plex auth background
  // and the poster scrim (z-0 and z-[5] in Login) so it isn't dimmed, and
  // below the sign-in card (z-10).
  if (!hasPosters) {
    return <div className="brand-backdrop fixed inset-0 z-[6]" aria-hidden="true" />;
  }

  // Alternate directions for diagonal cascade effect
  const directions: Array<'left' | 'right'> = ['left', 'right', 'left', 'right'];

  return (
    <div
      className={`fixed inset-0 overflow-hidden z-[2] ${className}`}
      style={{
        perspective: '1000px',
        perspectiveOrigin: '50% 50%'
      }}
    >
      {/* Poster container */}
      <div
        className={`fixed inset-0 login-posters-container ${isFading ? 'login-posters-fading' : ''}`}
        onTransitionEnd={(e) => {
          // Only handle opacity transition on the container itself
          if (e.propertyName === 'opacity' && e.target === e.currentTarget && isFading) {
            handleFadeComplete();
          }
        }}
      >
        {/* Render 4 poster rows */}
        {posterRows.map((row, index) => (
          <LoginPosterRow
            key={`row-${index}`}
            posters={row}
            rowIndex={index}
            direction={directions[index]}
            isExiting={isExiting}
            onExitComplete={handleRowExitComplete}
          />
        ))}
      </div>

      {/* Vignette overlay - edge fade effect */}
      <div className={`login-posters-vignette fixed inset-0 ${isFading ? 'login-posters-fading' : ''}`} />
    </div>
  );
};

LoginPosters.displayName = 'LoginPosters';

export default LoginPosters;

import React, { useState, useCallback, useRef } from 'react';
import { useLoginPosters } from '../hooks/useLoginPosters';
import LoginPosterRow from './LoginPosterRow';

interface LoginPostersProps {
  className?: string;
  isExiting?: boolean;
  onExitComplete?: () => void;
  onPostersOffScreen?: () => void; // Called when all poster rows have slid off screen
}

// Number of poster rows
const TOTAL_ROWS = 4;

/**
 * Animated poster background for the "Posters" login design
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
    if (completedRowsRef.current >= TOTAL_ROWS) {
      // Notify parent that posters are off screen (for modal fade timing)
      if (onPostersOffScreen) {
        onPostersOffScreen();
      }
      setIsFading(true);
    }
  }, [onPostersOffScreen]);

  // Called when the fade animation completes
  const handleFadeComplete = useCallback(() => {
    if (onExitComplete) {
      onExitComplete();
    }
  }, [onExitComplete]);

  // Loading state - show dark background while fetching
  if (loading) {
    return <div className="absolute inset-0 bg-plex-black" />;
  }

  // Error or no data - fall back to dark background
  if (error || posterRows.length === 0) {
    return <div className="absolute inset-0 bg-plex-black" />;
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

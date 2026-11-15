import React, { useState, useEffect } from 'react';

/**
 * Development-only floating indicator that displays the current Tailwind breakpoint
 * Only visible when running in development mode (npm run dev)
 * Automatically updates as the browser window is resized
 */
export const BreakpointIndicator: React.FC = () => {
  // Check if we're in development mode (Vite provides import.meta.env.DEV)
  const isDevelopment = import.meta.env.DEV;

  // Helper function to get breakpoint from width
  const getBreakpoint = (w: number): string => {
    if (w >= 1536) {
      return '2xl';
    } else if (w >= 1280) {
      return 'xl';
    } else if (w >= 768) {
      // md and lg are both 768px: lg is the phone/desktop layout switch (tailwind.config.js).
      return 'lg';
    } else if (w >= 640) {
      return 'sm';
    } else {
      return 'default';
    }
  };

  // Initialize state with current values
  const [breakpoint, setBreakpoint] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return getBreakpoint(window.innerWidth);
    }
    return 'default';
  });
  const [width, setWidth] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      return window.innerWidth;
    }
    return 0;
  });

  useEffect(() => {
    if (!isDevelopment) return;

    const updateBreakpoint = () => {
      const w = window.innerWidth;
      setWidth(w);
      setBreakpoint(getBreakpoint(w));
    };

    // Initial update
    updateBreakpoint();

    // Update on resize
    window.addEventListener('resize', updateBreakpoint);

    return () => {
      window.removeEventListener('resize', updateBreakpoint);
    };
  }, [isDevelopment]);

  if (!isDevelopment) {
    return null;
  }

  return (
    <div className="fixed bottom-20 lg:bottom-4 right-4 z-[9999] pointer-events-none">
      <div className="bg-black/80 backdrop-blur-sm text-white px-3 py-2 rounded-lg border border-white/20 shadow-lg">
        <div className="flex items-center gap-2 text-xs font-mono">
          <span className="text-gray-400">Breakpoint:</span>
          <span className="text-plex-orange font-bold">{breakpoint}</span>
          <span className="text-gray-500">({width}px)</span>
        </div>
      </div>
    </div>
  );
};


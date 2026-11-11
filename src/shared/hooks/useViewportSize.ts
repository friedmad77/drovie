import { useState, useEffect } from 'react';

interface ViewportSize {
  width: number;
  height: number;
}

interface GridCalculation {
  itemsPerRow: number;
  rowsVisible: number;
  totalVisible: number;
  bufferRows: number;
  totalWithBuffer: number;
}

export const useViewportSize = () => {
  const [viewport, setViewport] = useState<ViewportSize>({
    width: typeof window !== 'undefined' ? window.innerWidth : 1920,
    height: typeof window !== 'undefined' ? window.innerHeight : 1080,
  });

  useEffect(() => {
    const handleResize = () => {
      setViewport({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  return viewport;
};

export const useGridCalculation = () => {
  const { width, height } = useViewportSize();

  // Calculate items per row based on Tailwind responsive breakpoints
  // grid-cols-2 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-7 2xl:grid-cols-9
  const getItemsPerRow = (width: number): number => {
    if (width >= 1536) return 9; // 2xl
    if (width >= 1280) return 7; // xl
    if (width >= 1024) return 5; // lg
    if (width >= 768) return 4;  // md
    return 2; // base/sm
  };

  const calculateGrid = (): GridCalculation => {
    const itemsPerRow = getItemsPerRow(width);
    
    // Estimate movie card height (poster aspect ratio 2:3 + details + button)
    // Card width varies by screen size, but rough estimates:
    const cardWidth = width / itemsPerRow - 24; // Account for gap
    const cardHeight = (cardWidth * 1.5) + 80; // Poster (3:2 ratio) + text + button
    
    const rowsVisible = Math.ceil(height / cardHeight);
    const totalVisible = itemsPerRow * rowsVisible;
    
    // Add buffer rows (2 above and below visible area)
    const bufferRows = 4;
    const totalWithBuffer = itemsPerRow * (rowsVisible + bufferRows);
    
    return {
      itemsPerRow,
      rowsVisible,
      totalVisible,
      bufferRows,
      totalWithBuffer,
    };
  };

  return calculateGrid();
};
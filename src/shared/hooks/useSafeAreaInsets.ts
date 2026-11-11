import { useState, useEffect, useMemo, useCallback } from 'react';

/**
 * useSafeAreaInsets - Provides stable safe area inset values for iOS PWA
 *
 * iOS PWA has a known bug where `env(safe-area-inset-bottom)` can report
 * incorrect values during certain state transitions (drawer open/close,
 * keyboard appear/disappear, etc.). This hook measures the safe area
 * using JavaScript and provides a stable cached value.
 *
 * The hook:
 * 1. Creates a hidden measurement div on mount
 * 2. Reads the computed height (which uses env(safe-area-inset-bottom))
 * 3. Caches this value to prevent fluctuations during transitions
 * 4. Only updates when the visualViewport actually changes size
 */
export const useSafeAreaInsets = () => {
  const [bottomInset, setBottomInset] = useState(0);
  const [isInitialized, setIsInitialized] = useState(false);

  // Detect iOS PWA standalone mode
  const isIOSPWA = useMemo(() => {
    if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;

    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    const isStandalone = 'standalone' in navigator &&
      (navigator as { standalone?: boolean }).standalone === true;
    const isDisplayModeStandalone = window.matchMedia('(display-mode: standalone)').matches;

    return isIOS && (isStandalone || isDisplayModeStandalone);
  }, []);

  // Measure the safe area inset using a hidden element
  const measureSafeArea = useCallback(() => {
    if (typeof document === 'undefined') return 0;

    // Create a temporary measurement element
    const measureDiv = document.createElement('div');
    measureDiv.style.cssText = `
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      height: env(safe-area-inset-bottom, 0px);
      pointer-events: none;
      visibility: hidden;
      z-index: -9999;
    `;

    document.body.appendChild(measureDiv);
    const height = measureDiv.getBoundingClientRect().height;
    document.body.removeChild(measureDiv);

    return height;
  }, []);

  // Initial measurement
  useEffect(() => {
    // Measure on mount with a slight delay to ensure layout is stable
    const timeoutId = setTimeout(() => {
      const inset = measureSafeArea();
      setBottomInset(inset);
      setIsInitialized(true);
    }, 100);

    return () => clearTimeout(timeoutId);
  }, [measureSafeArea]);

  // Listen for actual viewport size changes (not transient ones)
  useEffect(() => {
    if (!isInitialized) return;

    // Track the initial window dimensions
    let lastWindowHeight = window.innerHeight;
    let lastWindowWidth = window.innerWidth;
    let debounceTimeout: ReturnType<typeof setTimeout>;

    const handleResize = () => {
      const heightDiff = Math.abs(window.innerHeight - lastWindowHeight);
      const widthDiff = Math.abs(window.innerWidth - lastWindowWidth);

      // For iOS PWA: always remeasure on resize events (handles synthetic resize after drawer close)
      // For others: only remeasure on significant size changes (>50px)
      const shouldRemeasure = isIOSPWA || heightDiff > 50 || widthDiff > 50;

      if (shouldRemeasure) {
        // Debounce to avoid measuring during animated transitions
        // Use shorter delay for iOS PWA since we want faster response to drawer close
        clearTimeout(debounceTimeout);
        debounceTimeout = setTimeout(() => {
          const inset = measureSafeArea();
          setBottomInset(inset);
          lastWindowHeight = window.innerHeight;
          lastWindowWidth = window.innerWidth;
        }, isIOSPWA ? 50 : 300);
      }
    };

    window.addEventListener('resize', handleResize);

    // Also listen to visualViewport changes for iOS
    const viewport = window.visualViewport;
    if (viewport) {
      viewport.addEventListener('resize', handleResize);
    }

    return () => {
      window.removeEventListener('resize', handleResize);
      if (viewport) {
        viewport.removeEventListener('resize', handleResize);
      }
      clearTimeout(debounceTimeout);
    };
  }, [isInitialized, measureSafeArea, isIOSPWA]);

  return {
    bottom: bottomInset,
    isIOSPWA,
    isInitialized,
    // Provide a style object for easy use
    // Always use JS-measured value for consistent behavior across all platforms
    // This avoids CSS env() returning unexpected values in dev tools or simulators
    bottomPaddingStyle: { paddingBottom: `${bottomInset}px` },
    bottomHeightStyle: { height: `${bottomInset}px` },
  };
};

export default useSafeAreaInsets;

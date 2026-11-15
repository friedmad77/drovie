import { describe, it, expect, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useViewportDetection, LAYOUT_BREAKPOINT } from '../useViewportDetection';

/** Phones get the phone layout; tablets and narrow windows get the desktop layout. */
const original = window.innerWidth;
const setWidth = (w: number) => Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });

describe('layout breakpoint', () => {
  afterEach(() => setWidth(original));

  it('is 768px', () => {
    expect(LAYOUT_BREAKPOINT).toBe(768);
  });

  it.each([
    [390, true],
    [767, true],
    [768, false],
    [820, false],
    [1440, false],
  ])('width %i → phone layout %s', (width, phone) => {
    setWidth(width);
    const { result } = renderHook(() => useViewportDetection());
    expect(result.current.isMobile).toBe(phone);
    expect(result.current.isDesktop).toBe(!phone);
    expect(result.current.isTablet).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import {
  SIDEBAR_WIDTH_DEFAULT,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  clampSidebarWidth,
  parseSidebarWidth,
  sidebarDragResult,
} from '../../../src/shared/utils/sidebarWidth';

describe('sidebarWidth', () => {
  it('clamps to the limits and rounds', () => {
    expect(clampSidebarWidth(50)).toBe(SIDEBAR_WIDTH_MIN);
    expect(clampSidebarWidth(9999)).toBe(SIDEBAR_WIDTH_MAX);
    expect(clampSidebarWidth(300.6)).toBe(301);
  });

  it('parses a stored width, falling back to the default for missing or bad values', () => {
    expect(parseSidebarWidth('320')).toBe(320);
    expect(parseSidebarWidth('1000')).toBe(SIDEBAR_WIDTH_MAX);
    expect(parseSidebarWidth(null)).toBe(SIDEBAR_WIDTH_DEFAULT);
    expect(parseSidebarWidth('')).toBe(SIDEBAR_WIDTH_DEFAULT);
    expect(parseSidebarWidth('wide')).toBe(SIDEBAR_WIDTH_DEFAULT);
  });

  it('collapses when dragged well past the minimum, otherwise clamps', () => {
    expect(sidebarDragResult(100)).toEqual({ collapse: true });
    expect(sidebarDragResult(170)).toEqual({ collapse: false, width: SIDEBAR_WIDTH_MIN });
    expect(sidebarDragResult(310)).toEqual({ collapse: false, width: 310 });
  });
});

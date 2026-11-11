import { normalizeToPercent, clampPercent, normalizeProgress } from './progressNormalization';

describe('normalizeToPercent', () => {
  it('passes integer percents through', () => {
    expect(normalizeToPercent(0)).toBe(0);
    expect(normalizeToPercent(50)).toBe(50);
    expect(normalizeToPercent(100)).toBe(100);
  });

  it('preserves sub-1% values (the bug that motivated this helper)', () => {
    // put.io legitimately reports percent_done = 0.92 when a transfer
    // is at 0.92% complete. The old heuristic multiplied by 100 and
    // returned 92, inflating the apparent progress.
    expect(normalizeToPercent(0.92)).toBe(0.92);
    expect(normalizeToPercent(0.5)).toBe(0.5);
    expect(normalizeToPercent(0.01)).toBe(0.01);
  });

  it('clamps to [0, 100]', () => {
    expect(normalizeToPercent(-5)).toBe(0);
    expect(normalizeToPercent(150)).toBe(100);
  });

  it('returns 0 for null / undefined / NaN / Infinity', () => {
    expect(normalizeToPercent(null)).toBe(0);
    expect(normalizeToPercent(undefined)).toBe(0);
    expect(normalizeToPercent(NaN)).toBe(0);
    expect(normalizeToPercent(Infinity)).toBe(0);
    expect(normalizeToPercent(-Infinity)).toBe(0);
  });

  it('exposes normalizeProgress as a back-compat alias', () => {
    expect(normalizeProgress).toBe(normalizeToPercent);
  });
});

describe('clampPercent', () => {
  it('clamps to [0, 100]', () => {
    expect(clampPercent(-1)).toBe(0);
    expect(clampPercent(0)).toBe(0);
    expect(clampPercent(50)).toBe(50);
    expect(clampPercent(100)).toBe(100);
    expect(clampPercent(150)).toBe(100);
  });

  it('returns 0 for non-finite input', () => {
    expect(clampPercent(NaN)).toBe(0);
    expect(clampPercent(Infinity)).toBe(0);
  });
});

import { nextTick } from '../nextTick';

describe('nextTick', () => {
  const armed = Date.UTC(2026, 10, 12, 0, 0, 0);
  const minute = 60 * 1000;

  it('is null when no timer is armed', () => {
    expect(nextTick(null, 60, armed)).toBeNull();
    expect(nextTick(armed, null, armed)).toBeNull();
  });

  it('is one interval after arming before the first tick', () => {
    expect(nextTick(armed, 60, armed + 5 * minute)).toBe(new Date(armed + 60 * minute).toISOString());
  });

  it('skips past ticks that already fired', () => {
    expect(nextTick(armed, 60, armed + 125 * minute)).toBe(new Date(armed + 180 * minute).toISOString());
  });
});

import { describe, it, expect } from 'vitest';
import { findOpaqueBounds } from '../../../src/shared/components/detail-hero/useTrimmedLogo';

const image = (w: number, h: number, opaque: Array<[number, number, number?]>) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (const [x, y, a = 255] of opaque) data[(y * w + x) * 4 + 3] = a;
  return data;
};

describe('findOpaqueBounds', () => {
  it('finds the box around visible pixels', () => {
    expect(findOpaqueBounds(image(10, 8, [[2, 3], [7, 5]]), 10, 8)).toEqual({ left: 2, top: 3, right: 7, bottom: 5 });
  });

  it('ignores near-invisible haze', () => {
    expect(findOpaqueBounds(image(10, 8, [[0, 0, 4], [4, 4]]), 10, 8)).toEqual({ left: 4, top: 4, right: 4, bottom: 4 });
  });

  it('returns null for a fully transparent image', () => {
    expect(findOpaqueBounds(image(4, 4, []), 4, 4)).toBeNull();
  });
});

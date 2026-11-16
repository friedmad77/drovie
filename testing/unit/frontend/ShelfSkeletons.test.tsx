import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { bootSkeletonVariant } from '../../../src/shared/utils/bootSkeleton';

vi.mock('../../../src/shared/utils/imageLoader', () => ({
  // Never settles: the poster stays in its loading state for the whole test.
  imageLoader: { loadImage: () => new Promise(() => {}) },
}));

import { FadeInPoster } from '../../../src/shared/components/ui/FadeInPoster';

describe('bootSkeletonVariant (PLX-316, PLX-319)', () => {
  it('gives Home and Discover the shelf skeleton', () => {
    expect(bootSkeletonVariant('/')).toBe('shelves');
    expect(bootSkeletonVariant('/discover')).toBe('shelves');
    expect(bootSkeletonVariant('/discover/')).toBe('shelves');
  });

  it('keeps the detail variants and the spinner elsewhere', () => {
    expect(bootSkeletonVariant('/movie/693134')).toBe('media');
    expect(bootSkeletonVariant('/person/1190668/timothee')).toBe('person');
    expect(bootSkeletonVariant('/tv/1/season/1/episode/2')).toBeNull();
    expect(bootSkeletonVariant('/settings')).toBeNull();
    expect(bootSkeletonVariant('/discovery')).toBeNull();
  });
});

describe('FadeInPoster', () => {
  it("holds the image's box while the poster loads, so the card keeps its height (PLX-319)", () => {
    const { container } = render(
      <FadeInPoster posterPath="/p.jpg" alt="Dune" className="w-full aspect-[2/3] object-contain" />,
    );
    expect(container.querySelector('img')).toBeNull();
    const spacer = container.querySelector('div[aria-hidden="true"]');
    expect(spacer).toHaveClass('w-full', 'aspect-[2/3]');
  });

  it('holds the box for the missing-poster skeleton too', () => {
    const { container } = render(
      <FadeInPoster posterPath={null} alt="Dune" className="w-full aspect-[2/3]" skeletonWhileMissing />,
    );
    expect(container.querySelector('div[aria-hidden="true"]')).toHaveClass('aspect-[2/3]');
  });
});

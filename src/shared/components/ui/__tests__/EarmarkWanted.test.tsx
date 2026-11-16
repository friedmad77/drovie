import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { EarmarkWanted } from '../PlexAvailabilityBadge';

// PLX-345: a wanted request with sources must not look like one still waiting for a source.
describe('EarmarkWanted', () => {
  it('shows the Ready pill, with the source count, once sources are found', () => {
    render(<EarmarkWanted torrentCount={12} healthScore={3} />);
    expect(screen.getByTestId('ready-badge')).toHaveTextContent('Ready');
    expect(screen.getByTestId('ready-badge')).toHaveTextContent('12');
  });

  it('keeps the calm corner earmark while no source is found', () => {
    const { container } = render(<EarmarkWanted />);
    expect(screen.queryByTestId('ready-badge')).toBeNull();
    expect(container.querySelector('[style*="clip-path"]')).not.toBeNull();
  });

  it('treats a zero count as no source', () => {
    render(<EarmarkWanted torrentCount={0} />);
    expect(screen.queryByTestId('ready-badge')).toBeNull();
  });
});

describe('PlexAvailabilityBadge earmark', () => {
  it('is green when on Plex and grey once watched, like iOS', async () => {
    const { PlexAvailabilityBadge } = await import('../PlexAvailabilityBadge');
    const { rerender } = render(<PlexAvailabilityBadge variant="earmark" isAvailableOnPlex />);
    expect(screen.getByTestId('earmark-on-plex')).toBeInTheDocument();
    rerender(<PlexAvailabilityBadge variant="earmark" isAvailableOnPlex isWatched />);
    expect(screen.getByTestId('earmark-watched')).toBeInTheDocument();
  });
});

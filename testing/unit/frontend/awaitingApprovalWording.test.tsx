import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MovieStatusBadge } from '../../../src/shared/components/ui/MovieStatusBadge';
import { MovieStatusDisplay } from '../../../src/features/movies/components/MovieStatusDisplay';
import type { MovieRequest } from '../../../src/shared/utils/apiTypes';

// While movies go through Radarr, a new request is `pending` until an admin
// approves it. Requesters must see that, not "Wanted" or the raw word.
describe('pending requests read "Waiting for approval"', () => {
  it('on the poster badge', () => {
    render(<MovieStatusBadge status="pending" />);
    expect(screen.getByText('Waiting for approval')).toBeInTheDocument();
  });

  it('on the movie details status, for my request and for someone else\'s', () => {
    const request = { status: 'pending' } as unknown as MovieRequest;
    const { unmount } = render(<MovieStatusDisplay isAvailable={false} userRequest={request} isRequestedByAnyone />);
    expect(screen.getByText('Waiting for approval')).toBeInTheDocument();
    unmount();
    render(<MovieStatusDisplay isAvailable={false} anyMovieRequest={request} isRequestedByAnyone />);
    expect(screen.getByText('Waiting for approval')).toBeInTheDocument();
  });

  it('shows wanted as Approved', () => {
    render(<MovieStatusBadge status="wanted" />);
    expect(screen.getByText('Approved')).toBeInTheDocument();
  });
});

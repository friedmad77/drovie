import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MovieStatusDisplay } from '../MovieStatusDisplay';
import type { MovieRequest } from '../../../../shared/utils/apiTypes';

const request = (status: string, count: number): MovieRequest =>
  ({
    id: '1',
    status,
    torrentAvailability: { count, bestQuality: null, bestSeeders: 0, healthScore: 3, lastChecked: new Date() },
  }) as unknown as MovieRequest;

describe('MovieStatusDisplay ready state (PLX-356)', () => {
  it('shows the Ready pill, not "Approved", for a wanted request with sources', () => {
    render(<MovieStatusDisplay isAvailable={false} userRequest={request('wanted', 4)} isRequestedByAnyone />);
    expect(screen.getByTestId('ready-badge')).toBeInTheDocument();
    expect(screen.queryByText('Approved')).not.toBeInTheDocument();
  });

  it('keeps "Approved" while no source has been found', () => {
    render(<MovieStatusDisplay isAvailable={false} userRequest={request('wanted', 0)} isRequestedByAnyone />);
    expect(screen.getByText('Approved')).toBeInTheDocument();
    expect(screen.queryByTestId('ready-badge')).not.toBeInTheDocument();
  });

  it('shows Ready for another user\'s request too', () => {
    render(<MovieStatusDisplay isAvailable={false} anyMovieRequest={request('wanted', 2)} isRequestedByAnyone />);
    expect(screen.getByTestId('ready-badge')).toBeInTheDocument();
  });
});

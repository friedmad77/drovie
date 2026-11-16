import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { EmptyState } from '../../../src/shared/components/ui/EmptyState';

// PLX-304: an empty section is one sentence and at most one button.

describe('EmptyState', () => {
  it('shows the sentence and a link button', () => {
    render(<MemoryRouter><EmptyState message="You haven't requested anything yet." action={{ label: 'Browse Discover', to: '/discover' }} /></MemoryRouter>);
    expect(screen.getByText("You haven't requested anything yet.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse Discover' })).toHaveAttribute('href', '/discover');
  });

  it('runs a button action', () => {
    const onClick = vi.fn();
    render(<MemoryRouter><EmptyState message="None match." action={{ label: 'Show all requests', onClick }} /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Show all requests' }));
    expect(onClick).toHaveBeenCalled();
  });

  it('shows no button when there is nothing to do', () => {
    render(<MemoryRouter><EmptyState message="Nothing is waiting." /></MemoryRouter>);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});

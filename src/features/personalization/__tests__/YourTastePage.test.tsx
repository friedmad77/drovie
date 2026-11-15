import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../pages/TasteProfilePage', () => ({
  TasteProfilePage: ({ embedded }: { embedded?: boolean }) => <div>profile{embedded ? '-embedded' : ''}</div>,
}));
vi.mock('../pages/PersonalizationPage', () => ({
  PersonalizationPage: ({ embedded }: { embedded?: boolean }) => <div>tune{embedded ? '-embedded' : ''}</div>,
}));

import { YourTastePage } from '../pages/YourTastePage';

const renderAt = (path: string) =>
  render(<MemoryRouter initialEntries={[path]}><YourTastePage /></MemoryRouter>);

describe('YourTastePage', () => {
  it('shows the profile at /personalization/profile', () => {
    renderAt('/personalization/profile');
    expect(screen.getByText('profile-embedded')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Profile' })).toHaveAttribute('aria-current', 'page');
  });

  it('shows the tuning controls at /personalization', () => {
    renderAt('/personalization');
    expect(screen.getByText('tune-embedded')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tune' })).toHaveAttribute('aria-current', 'page');
  });
});

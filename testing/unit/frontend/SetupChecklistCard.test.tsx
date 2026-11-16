import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// PLX-303 / PLX-295: Home lists setup still left, for admins only.

const getSetupReminders = vi.fn();
const dismissSetupReminder = vi.fn();
vi.mock('../../../src/shared/utils/apiClient', () => ({
  apiClient: {
    getSetupReminders: (...args: unknown[]) => getSetupReminders(...args),
    dismissSetupReminder: (...args: unknown[]) => dismissSetupReminder(...args),
  },
}));

let isAdmin = true;
vi.mock('../../../src/features/authentication/AuthContext', () => ({
  useAuth: () => ({ user: { username: 'dave', isAdmin } }),
}));

import { SetupChecklistCard } from '../../../src/features/requests/components/SetupChecklistCard';
import { __resetSetupRemindersForTests } from '../../../src/shared/hooks/useSetupReminders';

const renderCard = () => render(<MemoryRouter><SetupChecklistCard /></MemoryRouter>);

describe('SetupChecklistCard', () => {
  beforeEach(() => {
    __resetSetupRemindersForTests();
    getSetupReminders.mockReset();
    dismissSetupReminder.mockReset();
    isAdmin = true;
  });

  it('lists what is left, with the next step as the button', async () => {
    getSetupReminders.mockResolvedValue({ reminders: ['downloads', 'email'] });
    renderCard();
    expect(await screen.findByText('2 things left')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Set up Downloads/ })).toHaveAttribute('href', '/settings/downloads/download_client');
    expect(screen.getByText('Requests are kept, but nothing downloads.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Email: Not set/ })).toHaveAttribute('href', '/settings/notifications/email');
  });

  it('drops an item when dismissed and disappears when nothing is left', async () => {
    getSetupReminders.mockResolvedValue({ reminders: ['jackett'] });
    dismissSetupReminder.mockResolvedValue({ reminders: [] });
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss Jackett' }));
    await waitFor(() => expect(screen.queryByTestId('setup-checklist-card')).not.toBeInTheDocument());
    expect(dismissSetupReminder).toHaveBeenCalledWith('jackett');
  });

  it('renders nothing when setup is complete', async () => {
    getSetupReminders.mockResolvedValue({ reminders: [] });
    renderCard();
    await waitFor(() => expect(getSetupReminders).toHaveBeenCalled());
    expect(screen.queryByTestId('setup-checklist-card')).not.toBeInTheDocument();
  });

  it('shows nothing to non-admins and fetches nothing', () => {
    isAdmin = false;
    renderCard();
    expect(screen.queryByTestId('setup-checklist-card')).not.toBeInTheDocument();
    expect(getSetupReminders).not.toHaveBeenCalled();
  });
});

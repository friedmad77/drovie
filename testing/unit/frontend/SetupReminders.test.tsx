import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { renderHook } from '@testing-library/react';

/**
 * Setup steps the owner skipped show as orange dots in the Settings menus and
 * a banner on the section that finishes them, until set up or dismissed.
 */

const getSetupReminders = vi.fn();
const dismissSetupReminder = vi.fn();
vi.mock('../../../src/shared/utils/apiClient', () => ({
  apiClient: {
    getSetupReminders: (...args: unknown[]) => getSetupReminders(...args),
    dismissSetupReminder: (...args: unknown[]) => dismissSetupReminder(...args),
  },
}));

import {
  useSetupReminders,
  refreshSetupReminders,
  __resetSetupRemindersForTests,
} from '../../../src/shared/hooks/useSetupReminders';
import { SetupReminderBanner } from '../../../src/features/settings/components/SetupReminderBanner';
import { categoryHasReminder, remindersForSection } from '../../../src/shared/utils/setupPaths';

describe('setup reminders', () => {
  beforeEach(() => {
    __resetSetupRemindersForTests();
    getSetupReminders.mockReset();
    dismissSetupReminder.mockReset();
  });

  it('fetches nothing for a non-admin', async () => {
    const { result } = renderHook(() => useSetupReminders(false));
    expect(result.current.reminders).toEqual([]);
    expect(getSetupReminders).not.toHaveBeenCalled();
  });

  it('loads reminders once for every admin caller', async () => {
    getSetupReminders.mockResolvedValue({ reminders: ['email'] });
    const a = renderHook(() => useSetupReminders(true));
    const b = renderHook(() => useSetupReminders(true));
    await waitFor(() => expect(a.result.current.reminders).toEqual(['email']));
    expect(b.result.current.reminders).toEqual(['email']);
    expect(getSetupReminders).toHaveBeenCalledTimes(1);
  });

  it('re-checks after a settings save clears one', async () => {
    getSetupReminders.mockResolvedValueOnce({ reminders: ['email'] }).mockResolvedValueOnce({ reminders: [] });
    const { result } = renderHook(() => useSetupReminders(true));
    await waitFor(() => expect(result.current.reminders).toEqual(['email']));
    refreshSetupReminders();
    await waitFor(() => expect(result.current.reminders).toEqual([]));
  });

  it('shows a banner on the section that finishes the step, and dismisses it', async () => {
    getSetupReminders.mockResolvedValue({ reminders: ['email', 'integrations'] });
    dismissSetupReminder.mockResolvedValue({ reminders: ['integrations'] });

    render(<SetupReminderBanner sectionId="email" />);

    expect(await screen.findByText(/You skipped email during setup/)).toBeInTheDocument();
    expect(screen.queryByText(/You skipped the extras/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(screen.queryByText(/You skipped email/)).not.toBeInTheDocument());
    expect(dismissSetupReminder).toHaveBeenCalledWith('email');
  });

  it('shows nothing on a section with no skipped step', async () => {
    getSetupReminders.mockResolvedValue({ reminders: ['email'] });
    const { container } = render(<SetupReminderBanner sectionId="indexer" />);
    await waitFor(() => expect(getSetupReminders).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('maps each step to its Settings category and section', () => {
    expect(categoryHasReminder(['integrations'], 'connections')).toBe(true);
    expect(categoryHasReminder(['integrations'], 'notifications')).toBe(false);
    expect(remindersForSection(['appUrl', 'email', 'integrations'], 'notifications', 'email'))
      .toEqual(['email']);
    expect(remindersForSection(['appUrl', 'email', 'integrations'], 'general', 'server'))
      .toEqual(['appUrl']);
  });
});

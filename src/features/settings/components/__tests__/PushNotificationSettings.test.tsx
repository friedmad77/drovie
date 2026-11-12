import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ApnsStatus } from '../PushNotificationSettings';

const get = vi.fn();
vi.mock('../../../../shared/utils/apiClient', () => ({
  default: { get: (...args: unknown[]) => get(...args), post: vi.fn() },
}));

import { PushNotificationSettings } from '../PushNotificationSettings';

const stats = { totalSubscriptions: 4, activeSubscriptions: 2, recentSubscriptions: 1 };

function renderWith(apns: ApnsStatus) {
  get.mockImplementation((url: string) =>
    Promise.resolve(url === '/api/push/apns/status' ? apns : stats)
  );
  render(
    <MemoryRouter>
      <PushNotificationSettings settings={{ push_notifications_enabled: 'true' }} onSettingChange={vi.fn()} />
    </MemoryRouter>
  );
}

describe('PushNotificationSettings', () => {
  beforeEach(() => get.mockReset());

  it('separates browser-only settings from the iOS app status', async () => {
    renderWith({
      ready: true, bundleId: 'com.example.app', sandbox: false, production: true, missing: [],
      devices: { total: 3, production: 3, sandbox: 0, active: 2 },
    });

    expect(await screen.findByText('com.example.app')).toBeInTheDocument();
    expect(screen.getByText('iOS app')).toBeInTheDocument();
    expect(screen.getByText('Browsers only')).toBeInTheDocument();
    expect(screen.getByText(/The iOS app ignores them/)).toBeInTheDocument();
    expect(screen.getByText('What gets sent').closest('a')).toHaveAttribute('href', '/settings/notifications/events');
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('names the env vars an unconfigured server is missing', async () => {
    renderWith({
      ready: false, bundleId: null, sandbox: false, production: false,
      missing: ['APNS_TEAM_ID', 'APNS_BUNDLE_ID'],
      devices: { total: 0, production: 0, sandbox: 0, active: 0 },
    });

    expect(await screen.findByText('Not set up')).toBeInTheDocument();
    expect(screen.getByText('APNS_TEAM_ID')).toBeInTheDocument();
    expect(screen.getByText('APNS_BUNDLE_ID')).toBeInTheDocument();
  });
});

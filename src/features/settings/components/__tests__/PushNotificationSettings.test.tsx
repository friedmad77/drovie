import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ApnsStatus } from '../PushNotificationSettings';

const get = vi.fn();
const put = vi.fn();
vi.mock('../../../../shared/utils/apiClient', () => ({
  default: { get: (...args: unknown[]) => get(...args), post: vi.fn(), put: (...args: unknown[]) => put(...args) },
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
  beforeEach(() => { get.mockReset(); put.mockReset(); });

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

  it('explains relay mode, how many devices get full content, and the daily usage', async () => {
    renderWith({
      ready: true, mode: 'relay', bundleId: 'com.plexdrop.mobile', sandbox: true, production: true, missing: [],
      devices: { total: 4, production: 4, sandbox: 0, active: 3 },
      relay: {
        url: 'https://push.drovie.app', registered: true, disabled: false,
        usedToday: 12, dailyCap: 500, encryptedDevices: 3,
      },
    });

    expect(await screen.findByText(/iOS pushes go through the Drovie push relay at/)).toBeInTheDocument();
    expect(screen.getByText('push.drovie.app')).toBeInTheDocument();
    expect(screen.getByText(/3 of 4 devices get full notifications/)).toBeInTheDocument();
    expect(screen.getByText('12 of 500 pushes used today.')).toBeInTheDocument();
    expect(screen.queryByText(/switched this server off/)).not.toBeInTheDocument();
  });

  it('warns when the relay has switched this server off', async () => {
    renderWith({
      ready: true, mode: 'relay', bundleId: 'com.plexdrop.mobile', sandbox: true, production: true, missing: [],
      devices: { total: 1, production: 1, sandbox: 0, active: 1 },
      relay: {
        url: 'https://push.drovie.app', registered: true, disabled: true,
        usedToday: null, dailyCap: null, encryptedDevices: 1,
      },
    });

    expect(await screen.findByText(/switched this server off/)).toBeInTheDocument();
  });

  it('offers the relay on a server without an Apple key and saves the switch straight away', async () => {
    const offStatus: ApnsStatus = {
      ready: false, mode: 'off', relayAvailable: true, bundleId: null, sandbox: false, production: false,
      missing: ['APNS_TEAM_ID', 'APNS_BUNDLE_ID'],
      devices: { total: 2, production: 2, sandbox: 0, active: 2 },
    };
    renderWith(offStatus);

    expect(await screen.findByText('Send iPhone pushes through the Drovie push relay')).toBeInTheDocument();
    expect(screen.getByText('push.drovie.app')).toBeInTheDocument();
    // A self-hoster is not told to add Apple env vars they can't have.
    expect(screen.queryByText('APNS_TEAM_ID')).not.toBeInTheDocument();

    put.mockResolvedValue({ ...offStatus, ready: true, mode: 'relay', missing: [] });
    const toggle = screen.getByText('Send iPhone pushes through the Drovie push relay').closest('div.flex.items-center')!;
    fireEvent.click(toggle.querySelector('button')!);
    await waitFor(() => expect(put).toHaveBeenCalledWith('/api/push/apns/relay', { enabled: true }));
  });

  it('does not offer the relay on a server with its own Apple key', async () => {
    renderWith({
      ready: true, mode: 'direct', relayAvailable: false, bundleId: 'com.example.app', sandbox: true, production: true, missing: [],
      devices: { total: 1, production: 1, sandbox: 0, active: 1 },
    });
    await screen.findByText('com.example.app');
    expect(screen.queryByText(/Drovie push relay/)).not.toBeInTheDocument();
  });
});

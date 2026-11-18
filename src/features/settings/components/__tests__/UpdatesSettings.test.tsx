import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { UpdatesOverview } from '../../../../shared/utils/apiTypes';

const getUpdates = vi.fn();
const saveDesiredVersion = vi.fn();
const checkForUpdates = vi.fn();
vi.mock('../../../../shared/utils/apiClient', () => {
  const client = {
    getUpdates: () => getUpdates(),
    saveDesiredVersion: (d: unknown) => saveDesiredVersion(d),
    checkForUpdates: () => checkForUpdates(),
  };
  return { __esModule: true, default: client, apiClient: client };
});

import { UpdatesSettings } from '../UpdatesSettings';

const base = (over: Partial<UpdatesOverview> = {}): UpdatesOverview => ({
  current: { name: 'Drovie', version: 'edge', channel: 'edge', commit: '95c4a4d0000', apiVersion: 1, features: [], latest: 'edge', updateAvailable: true },
  desired: { channel: null, pin: null, effectiveChannel: 'edge', target: 'edge' },
  appliedBy: 'deploy',
  checkEnabled: true,
  repo: 'friedmad77/drovie',
  check: {
    channel: 'edge', checkedAt: new Date().toISOString(), error: null, updateAvailable: true, behindBy: 2,
    latest: { version: 'edge', commit: 'abcdef1', publishedAt: null, url: 'https://github.com/x', notes: '• fix: one\n• feat: two' },
    releases: [
      { version: '0.9.0-beta.1', name: '', prerelease: true, publishedAt: null, url: '', notes: '', older: false },
      { version: '0.7.3', name: '', prerelease: false, publishedAt: null, url: '', notes: '', older: true },
    ],
    nightlyCommits: [],
  } as unknown as UpdatesOverview['check'],
  ...over,
});

const openChannels = async () => userEvent.click(await screen.findByTestId('channel-select'));

beforeEach(() => {
  getUpdates.mockReset();
  saveDesiredVersion.mockReset();
  checkForUpdates.mockReset();
});

describe('UpdatesSettings', () => {
  it('shows the running build and that edge has moved on', async () => {
    getUpdates.mockResolvedValue(base());
    render(<UpdatesSettings formData={{}} onSettingChange={vi.fn()} />);
    expect(await screen.findByText('edge (95c4a4d)')).toBeInTheDocument();
    expect(screen.getByText('Update available')).toBeInTheDocument();
    expect(screen.getByTestId('update-available')).toHaveTextContent('2 changes on edge');
    // Prod: the deploy job applies it, so no compose commands and no how-to.
    expect(screen.queryByTestId('compose-commands')).toBeNull();
    expect(screen.queryByTestId('how-to-update')).toBeNull();
  });

  it('switches channel only after confirming', async () => {
    getUpdates.mockResolvedValue(base());
    saveDesiredVersion.mockResolvedValue(base({ desired: { channel: 'beta', pin: null, effectiveChannel: 'beta', target: 'beta' } }));
    render(<UpdatesSettings formData={{}} onSettingChange={vi.fn()} />);
    await openChannels();
    await userEvent.click(screen.getByRole('radio', { name: /Beta/ }));
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(saveDesiredVersion).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Switch' }));
    expect(saveDesiredVersion).toHaveBeenCalledWith({ channel: 'beta', pin: null });
    expect(await screen.findByTestId('pending-switch')).toHaveTextContent('Waiting to move to Beta');
  });

  it('warns that edge is for testing, in the list and before switching (PLX-382)', async () => {
    getUpdates.mockResolvedValue(base({
      current: { name: 'Drovie', version: '0.8.0', channel: 'stable', commit: null, apiVersion: 1, features: [], latest: null, updateAvailable: false },
      desired: { channel: null, pin: null, effectiveChannel: 'stable', target: 'stable' },
    }));
    render(<UpdatesSettings formData={{}} onSettingChange={vi.fn()} />);
    await openChannels();
    const edge = screen.getByRole('radio', { name: /Edge/ });
    expect(edge).toHaveTextContent(/For testing Drovie itself/);
    expect(screen.getByRole('radio', { name: /Stable/ })).not.toHaveTextContent(/For testing/);
    await userEvent.click(edge);
    expect(await screen.findByText(/follow the edge channel\. For testing Drovie itself/)).toBeInTheDocument();
    expect(saveDesiredVersion).not.toHaveBeenCalled();
  });

  it('pins the running edge build by commit', async () => {
    getUpdates.mockResolvedValue(base());
    saveDesiredVersion.mockResolvedValue(base({ desired: { channel: null, pin: 'sha-95c4a4d', effectiveChannel: 'edge', target: 'sha-95c4a4d' } }));
    render(<UpdatesSettings formData={{}} onSettingChange={vi.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: /Pin to the version running now \(sha-95c4a4d\)/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Pin' }));
    expect(saveDesiredVersion).toHaveBeenCalledWith({ channel: null, pin: 'sha-95c4a4d' });
    expect(await screen.findByText('sha-95c4a4d')).toBeInTheDocument();
  });

  it('offers older releases only as disabled choices', async () => {
    getUpdates.mockResolvedValue(base());
    render(<UpdatesSettings formData={{}} onSettingChange={vi.fn()} />);
    const select = await screen.findByRole('combobox');
    expect(within(select).getByRole('option', { name: /0\.7\.3/ })).toBeDisabled();
    expect(within(select).getByRole('option', { name: /0\.9\.0-beta\.1/ })).not.toBeDisabled();
  });

  it('shows self-hosters the commands for the target', async () => {
    getUpdates.mockResolvedValue(base({ appliedBy: null, desired: { channel: 'stable', pin: null, effectiveChannel: 'stable', target: 'stable' } }));
    render(<UpdatesSettings formData={{}} onSettingChange={vi.fn()} />);
    expect(await screen.findByTestId('compose-commands')).toHaveTextContent('DROVIE_VERSION=stable');
  });

  it('tells a self-hoster how to install an available update (PLX-388)', async () => {
    getUpdates.mockResolvedValue(base({ appliedBy: null }));
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<UpdatesSettings formData={{}} onSettingChange={vi.fn()} />);
    const how = await screen.findByTestId('how-to-update');
    expect(screen.getByTestId('update-available')).toContainElement(how);
    expect(how).toHaveTextContent('docker compose pull && docker compose up -d');
    expect(how).toHaveTextContent(/backs up the database/);
    expect(within(how).getByRole('link', { name: /Full upgrade guide/ })).toHaveAttribute('href', expect.stringContaining('docs/self-hosting/upgrading.md'));

    await userEvent.click(within(how).getByRole('button', { name: 'Copy update command' }));
    expect(writeText).toHaveBeenCalledWith('docker compose pull && docker compose up -d');
    expect(await within(how).findByText('Copied')).toBeInTheDocument();

    expect(screen.queryByTestId('other-setups')).toBeNull();
    await userEvent.click(within(how).getByRole('button', { name: /Unraid, Portainer/ }));
    expect(screen.getByTestId('other-setups')).toHaveTextContent(/Portainer/);
  });

  it('points at the DROVIE_VERSION step when the saved channel is not the running one', async () => {
    getUpdates.mockResolvedValue(base({ appliedBy: null, desired: { channel: 'beta', pin: null, effectiveChannel: 'beta', target: 'beta' } }));
    render(<UpdatesSettings formData={{}} onSettingChange={vi.fn()} />);
    expect(await screen.findByTestId('how-to-update')).toHaveTextContent(/Set DROVIE_VERSION in \.env as shown under Applying changes/);
  });

  it('shows no how-to when nothing newer is out', async () => {
    const b = base({ appliedBy: null });
    getUpdates.mockResolvedValue({ ...b, check: { ...b.check!, updateAvailable: false } });
    render(<UpdatesSettings formData={{}} onSettingChange={vi.fn()} />);
    expect(await screen.findByText('Up to date')).toBeInTheDocument();
    expect(screen.queryByTestId('how-to-update')).toBeNull();
  });

  it('shows the newest build and its date in each channel option (PLX-390)', async () => {
    const b = base();
    getUpdates.mockResolvedValue({
      ...b,
      check: {
        ...b.check!,
        channels: {
          stable: { version: '0.8.1', commit: null, publishedAt: '2026-11-14T12:00:00Z' },
          beta: { version: '0.9.0-beta.1', commit: null, publishedAt: '2026-11-16T12:00:00Z' },
          nightly: { version: 'nightly', commit: '1111111', publishedAt: '2026-11-18T12:00:00Z' },
          edge: null,
        },
      },
    });
    render(<UpdatesSettings formData={{}} onSettingChange={vi.fn()} />);
    await openChannels();
    expect(screen.getByTestId('channel-latest-stable')).toHaveTextContent(/Newest: 0\.8\.1 · Nov 14/);
    expect(screen.getByRole('radio', { name: /Beta/ })).toHaveTextContent(/0\.9\.0-beta\.1 · Nov 16/);
    expect(screen.getByTestId('channel-latest-nightly')).toHaveTextContent(/1111111 · Nov 18/);
    // GitHub had no answer for edge: no label rather than a wrong one.
    expect(screen.queryByTestId('channel-latest-edge')).toBeNull();
  });

  const withChannels = () => {
    const b = base();
    return {
      ...b,
      check: {
        ...b.check!,
        channels: {
          stable: { version: '0.8.1', commit: null, publishedAt: null, url: 'https://github.com/friedmad77/drovie/releases/tag/v0.8.1' },
          beta: { version: '0.9.0-beta.1', commit: null, publishedAt: null, url: 'https://github.com/friedmad77/drovie/releases/tag/v0.9.0-beta.1' },
          nightly: { version: 'nightly', commit: '1111111', publishedAt: null, url: 'https://github.com/friedmad77/drovie/commits/1111111' },
          edge: { version: 'edge', commit: 'abcdef1', publishedAt: null, url: 'https://github.com/friedmad77/drovie/commits/abcdef1' },
        },
      },
    };
  };

  it('shows only the followed channel until the picker is opened', async () => {
    getUpdates.mockResolvedValue(withChannels());
    render(<UpdatesSettings formData={{}} onSettingChange={vi.fn()} />);
    const trigger = await screen.findByTestId('channel-select');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveTextContent(/Edge/);
    expect(screen.queryByRole('radio')).toBeNull();
    // The followed channel's notes sit at the end of the row, as in the open list, outside the button.
    const notes = screen.getByRole('link', { name: /Changes for Edge/ });
    expect(trigger).not.toContainElement(notes);
    expect(notes).toHaveAttribute('href', 'https://github.com/friedmad77/drovie/commits/abcdef1');

    await userEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    expect(screen.getByRole('radio', { name: /Edge/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: /Edge/ })).toHaveFocus();
  });

  it('opens a channel’s notes without choosing it', async () => {
    getUpdates.mockResolvedValue(withChannels());
    render(<UpdatesSettings formData={{}} onSettingChange={vi.fn()} />);
    await openChannels();
    const link = screen.getByRole('link', { name: /Release notes for Beta/ });
    expect(link).toHaveAttribute('href', 'https://github.com/friedmad77/drovie/releases/tag/v0.9.0-beta.1');
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('radio', { name: /Beta/ })).not.toContainElement(link);
    await userEvent.click(link);
    expect(screen.queryByText('Switch to Beta?')).toBeNull();
    expect(screen.getByRole('radiogroup')).toBeInTheDocument();
  });

  it('closes on Escape and on a click outside, choosing nothing', async () => {
    getUpdates.mockResolvedValue(withChannels());
    render(<UpdatesSettings formData={{}} onSettingChange={vi.fn()} />);
    await openChannels();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: /Stable/ })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.getByTestId('channel-select')).toHaveFocus();

    await openChannels();
    await userEvent.click(screen.getByText('This server'));
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByText(/^Switch to/)).toBeNull();
  });

  it('choosing the followed channel just closes the list', async () => {
    getUpdates.mockResolvedValue(withChannels());
    render(<UpdatesSettings formData={{}} onSettingChange={vi.fn()} />);
    await openChannels();
    await userEvent.click(screen.getByRole('radio', { name: /Edge/ }));
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByText(/^Switch to/)).toBeNull();
  });

  it('links the running build’s notes from the This server card', async () => {
    getUpdates.mockResolvedValue(base({
      current: { name: 'Drovie', version: '0.8.0', channel: 'stable', commit: null, apiVersion: 1, features: [], latest: null, updateAvailable: false },
    }));
    render(<UpdatesSettings formData={{}} onSettingChange={vi.fn()} />);
    const link = await screen.findByTestId('running-notes');
    expect(link).toHaveTextContent('Release notes');
    expect(link).toHaveAttribute('href', 'https://github.com/friedmad77/drovie/releases/tag/v0.8.0');
  });

  it('a dev build gets no notes link', async () => {
    getUpdates.mockResolvedValue(base({
      current: { name: 'Drovie', version: 'dev', channel: 'dev', commit: null, apiVersion: 1, features: [], latest: null, updateAvailable: false },
    }));
    render(<UpdatesSettings formData={{}} onSettingChange={vi.fn()} />);
    await screen.findByText('This server');
    expect(screen.queryByTestId('running-notes')).toBeNull();
  });

  it('the check switch goes through the save bar', async () => {
    getUpdates.mockResolvedValue(base());
    const onSettingChange = vi.fn();
    render(<UpdatesSettings formData={{ update_check_enabled: 'true' }} onSettingChange={onSettingChange} />);
    await screen.findByText('Check for updates');
    const toggle = document.querySelector('#setting-update_check_enabled button, #setting-update_check_enabled [role="switch"]') as HTMLElement;
    await userEvent.click(toggle);
    expect(onSettingChange).toHaveBeenCalledWith('update_check_enabled', 'false');
  });
});

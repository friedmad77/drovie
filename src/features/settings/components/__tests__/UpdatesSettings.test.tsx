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
    // Prod: the deploy job applies it, so no compose commands.
    expect(screen.queryByTestId('compose-commands')).toBeNull();
  });

  it('switches channel only after confirming', async () => {
    getUpdates.mockResolvedValue(base());
    saveDesiredVersion.mockResolvedValue(base({ desired: { channel: 'beta', pin: null, effectiveChannel: 'beta', target: 'beta' } }));
    render(<UpdatesSettings formData={{}} onSettingChange={vi.fn()} />);
    await userEvent.click(await screen.findByRole('radio', { name: /Beta/ }));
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
    const edge = await screen.findByRole('radio', { name: /Edge/ });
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

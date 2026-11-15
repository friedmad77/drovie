import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Setting } from '../../../../shared/types/settings';

const testArr = vi.fn();
vi.mock('../../../../shared/utils/apiClient', () => ({
  __esModule: true,
  default: { testArr: (...args: unknown[]) => testArr(...args), testPutio: vi.fn() },
}));

import { DownloadClientsSettings as ArrSettings } from '../DownloadClientsSettings';

let nextId = 1;
const setting = (key: string, value: string, isSensitive = false) =>
  ({ id: nextId++, key, value, category: 'arr_config', is_sensitive: isSensitive, description: null } as unknown as Setting);

const emptySettings = () => [
  setting('radarr_url', ''),
  setting('radarr_api_key', '', true),
  setting('radarr_quality_profile_id', ''),
  setting('radarr_root_folder', ''),
  setting('radarr_tags', ''),
  setting('radarr_minimum_availability', 'released'),
  setting('sonarr_url', ''),
  setting('sonarr_api_key', '', true),
  setting('sonarr_quality_profile_id', ''),
  setting('sonarr_root_folder', ''),
  setting('sonarr_tags', ''),
  setting('sonarr_series_type', 'standard'),
  setting('sonarr_season_folder', 'true'),
  setting('sonarr_anime_enabled', 'true'),
  setting('sonarr_anime_quality_profile_id', ''),
  setting('sonarr_anime_root_folder', ''),
];

const radarrResult = {
  success: true,
  app: 'radarr',
  url: 'http://radarr:7878',
  appName: 'Radarr',
  version: '5.14.0',
  qualityProfiles: [{ id: 4, name: 'HD-1080p' }, { id: 6, name: 'Ultra-HD' }],
  rootFolders: [{ id: 1, path: '/movies', freeSpace: 2 * 1024 ** 4, accessible: true }],
  tags: [{ id: 2, label: 'drovie' }, { id: 3, label: 'kids' }],
};

beforeEach(() => {
  testArr.mockReset();
  nextId = 1;
});

describe('ArrSettings', () => {
  it('does not call the server until a connection is saved or tested', () => {
    render(<ArrSettings settings={emptySettings()} onSettingChange={vi.fn()} />);
    expect(testArr).not.toHaveBeenCalled();
    expect(screen.getAllByText(/Test the connection to choose/)).toHaveLength(2);
  });

  it('asks for the address and key before testing', async () => {
    render(<ArrSettings settings={emptySettings()} onSettingChange={vi.fn()} />);
    const radarr = screen.getByTestId('download-client-radarr');
    await userEvent.click(within(radarr).getByRole('button', { name: 'Test connection' }));
    expect(within(radarr).getByRole('alert')).toHaveTextContent('Add the Radarr address and API key first.');
    expect(testArr).not.toHaveBeenCalled();
  });

  it('tests the typed values and fills the pickers', async () => {
    testArr.mockResolvedValue(radarrResult);
    const onSettingChange = vi.fn();
    render(
      <ArrSettings
        settings={emptySettings()}
        onSettingChange={onSettingChange}
        formData={{ radarr_url: 'http://radarr:7878', radarr_api_key: 'abc' }}
      />
    );
    const radarr = screen.getByTestId('download-client-radarr');
    await userEvent.click(within(radarr).getByRole('button', { name: 'Test connection' }));

    expect(testArr).toHaveBeenCalledWith('radarr', { url: 'http://radarr:7878', apiKey: 'abc' });
    expect(await within(radarr).findByText('Connected · Radarr 5.14.0')).toBeInTheDocument();

    await userEvent.selectOptions(within(radarr).getByLabelText('Quality profile'), '6');
    expect(onSettingChange).toHaveBeenCalledWith('radarr_quality_profile_id', '6');

    expect(within(radarr).getByRole('option', { name: '/movies (2.0 TB free)' })).toBeInTheDocument();
    await userEvent.selectOptions(within(radarr).getByLabelText('Root folder'), '/movies');
    expect(onSettingChange).toHaveBeenCalledWith('radarr_root_folder', '/movies');

    await userEvent.click(within(radarr).getByRole('button', { name: 'kids' }));
    expect(onSettingChange).toHaveBeenCalledWith('radarr_tags', '3');
  });

  it('quietly tests a saved connection on open and keeps a value the server no longer has', async () => {
    testArr.mockResolvedValue(radarrResult);
    const settings = emptySettings().map(s => {
      if (s.key === 'radarr_url') return { ...s, value: 'http://radarr:7878' };
      if (s.key === 'radarr_api_key') return { ...s, value: 'saved' };
      if (s.key === 'radarr_quality_profile_id') return { ...s, value: '99' };
      if (s.key === 'radarr_tags') return { ...s, value: '2' };
      return s;
    });
    render(<ArrSettings settings={settings} onSettingChange={vi.fn()} />);

    await waitFor(() => expect(testArr).toHaveBeenCalledWith('radarr', {}));
    expect(testArr).toHaveBeenCalledTimes(1); // Sonarr has nothing saved.
    const radarr = screen.getByTestId('download-client-radarr');
    expect(await within(radarr).findByRole('option', { name: 'Profile 99 (no longer in Radarr)' })).toBeInTheDocument();
    expect(within(radarr).getByRole('button', { name: 'drovie' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('lets anime shows have their own Sonarr profile and folder, defaulting to the regular ones', async () => {
    testArr.mockResolvedValue({
      ...radarrResult, app: 'sonarr', appName: 'Sonarr', version: '4.0.10',
      rootFolders: [{ id: 1, path: '/tv', accessible: true }, { id: 2, path: '/anime', accessible: true }],
    });
    const onSettingChange = vi.fn();
    const { rerender } = render(
      <ArrSettings settings={emptySettings()} onSettingChange={onSettingChange} formData={{ sonarr_url: 'http://sonarr:8989', sonarr_api_key: 'abc' }} />
    );
    const sonarr = screen.getByTestId('download-client-sonarr');
    await userEvent.click(within(sonarr).getByRole('button', { name: 'Test connection' }));

    const profile = await within(sonarr).findByLabelText('Anime quality profile');
    expect(profile).toHaveValue('');
    expect(within(sonarr).getByLabelText('Anime root folder')).toHaveValue('');
    await userEvent.selectOptions(within(sonarr).getByLabelText('Anime root folder'), '/anime');
    expect(onSettingChange).toHaveBeenCalledWith('sonarr_anime_root_folder', '/anime');

    await userEvent.click(within(sonarr).getByLabelText('Add anime as anime series'));
    expect(onSettingChange).toHaveBeenCalledWith('sonarr_anime_enabled', 'false');
    rerender(
      <ArrSettings settings={emptySettings()} onSettingChange={onSettingChange} formData={{ sonarr_url: 'http://sonarr:8989', sonarr_api_key: 'abc', sonarr_anime_enabled: 'false' }} />
    );
    expect(within(sonarr).queryByLabelText('Anime quality profile')).not.toBeInTheDocument();
  });

  it('shows the server message when a test fails', async () => {
    testArr.mockRejectedValue(new Error('Sonarr rejected the API key.'));
    render(
      <ArrSettings
        settings={emptySettings()}
        onSettingChange={vi.fn()}
        formData={{ sonarr_url: 'http://sonarr:8989', sonarr_api_key: 'bad' }}
      />
    );
    const sonarr = screen.getByTestId('download-client-sonarr');
    await userEvent.click(within(sonarr).getByRole('button', { name: 'Test connection' }));
    expect(await within(sonarr).findByRole('alert')).toHaveTextContent('Sonarr rejected the API key.');
    expect(within(sonarr).getByText('Not connected')).toBeInTheDocument();
  });
});

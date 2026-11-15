import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { Setting } from '../../../../shared/types/settings';

vi.mock('../../../../shared/utils/apiClient', () => ({ __esModule: true, default: { testArr: vi.fn().mockReturnValue(new Promise(() => {})), testPutio: vi.fn().mockReturnValue(new Promise(() => {})) } }));

import { DownloadProviderSettings } from '../DownloadProviderSettings';
import { readDownloadProviders, usedForLabel } from '../../utils/downloadProviders';
import { DownloadClientsSettings } from '../DownloadClientsSettings';

const setting = (key: string, value: string, category = 'download_provider') =>
  ({ id: key.length, key, value, category, is_sensitive: false, description: null } as unknown as Setting);

describe('readDownloadProviders', () => {
  it('prefers unsaved edits and ignores values that do not fit the media type', () => {
    const settings = [setting('download_provider_movies', 'putio'), setting('download_provider_tv', 'radarr')];
    expect(readDownloadProviders(settings, { download_provider_movies: 'radarr' })).toEqual({ movies: 'radarr', tv: 'none' });
  });

  it('labels what a client is used for', () => {
    expect(usedForLabel(true, true)).toBe('movies and TV');
    expect(usedForLabel(false, true)).toBe('TV');
    expect(usedForLabel(false, false)).toBeNull();
  });
});

describe('DownloadProviderSettings', () => {
  it('saves one choice per media type through the page save bar', async () => {
    const onSettingChange = vi.fn();
    render(
      <MemoryRouter>
        <DownloadProviderSettings
          settings={[setting('download_provider_movies', 'putio'), setting('download_provider_tv', 'putio')]}
          formData={{}}
          onSettingChange={onSettingChange}
        />
      </MemoryRouter>,
    );

    await userEvent.selectOptions(screen.getByLabelText('Movies'), 'radarr');
    expect(onSettingChange).toHaveBeenCalledWith('download_provider_movies', 'radarr');

    await userEvent.selectOptions(screen.getByLabelText('TV'), 'none');
    expect(onSettingChange).toHaveBeenCalledWith('download_provider_tv', 'none');
  });

  it('points put.io users at the Release rules that rank Jackett results', () => {
    render(<MemoryRouter><DownloadProviderSettings settings={[]} formData={{}} onSettingChange={vi.fn()} /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Release rules' })).toHaveAttribute('href', '/settings/downloads/release_rules');
  });

  it('offers Sonarr for TV', async () => {
    const onSettingChange = vi.fn();
    render(<MemoryRouter><DownloadProviderSettings settings={[]} formData={{}} onSettingChange={onSettingChange} /></MemoryRouter>);
    const sonarr = screen.getByRole('option', { name: 'Sonarr' }) as HTMLOptionElement;
    expect(sonarr.disabled).toBe(false);
    await userEvent.selectOptions(screen.getByLabelText('TV'), 'sonarr');
    expect(onSettingChange).toHaveBeenCalledWith('download_provider_tv', 'sonarr');
  });
});

describe('Download clients: one card design for all three', () => {
  const clientSettings = () => [
    setting('radarr_url', '', 'arr_config'),
    setting('radarr_api_key', '', 'arr_config'),
    setting('sonarr_url', '', 'arr_config'),
    setting('sonarr_api_key', '', 'arr_config'),
    setting('putio_enabled', 'true', 'putio_config'),
    setting('putio_oauth_token', '', 'putio_config'),
  ];

  it('shows Radarr, Sonarr and put.io as labelled cards with the same parts', () => {
    render(<DownloadClientsSettings settings={clientSettings()} onSettingChange={vi.fn()} providers={{ movies: 'radarr', tv: 'putio' }} />);
    for (const [id, name] of [['radarr', 'Radarr'], ['sonarr', 'Sonarr'], ['putio', 'put.io']]) {
      const card = screen.getByTestId(`download-client-${id}`);
      expect(within(card).getByRole('heading', { level: 3, name })).toBeInTheDocument();
      expect(within(card).getByRole('button', { name: 'Test connection' })).toBeInTheDocument();
    }
  });

  it('says what each card is used for', () => {
    render(<DownloadClientsSettings settings={clientSettings()} onSettingChange={vi.fn()} providers={{ movies: 'radarr', tv: 'putio' }} />);
    expect(screen.getByTestId('download-client-radarr')).toHaveTextContent('Used for movies');
    expect(screen.getByTestId('download-client-sonarr')).toHaveTextContent('Not used');
    expect(screen.getByTestId('download-client-putio')).toHaveTextContent('Used for TV');
  });

  it('marks put.io as not used when nothing downloads with it, and hides the old on/off switch', () => {
    render(<DownloadClientsSettings settings={clientSettings()} onSettingChange={vi.fn()} providers={{ movies: 'radarr', tv: 'none' }} />);
    const putio = screen.getByTestId('download-client-putio');
    expect(putio).toHaveTextContent('Not used');
    expect(within(putio).queryByText(/enable put\.io/i)).not.toBeInTheDocument();
  });
});

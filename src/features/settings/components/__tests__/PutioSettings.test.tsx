import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Setting } from '../../../../shared/types/settings';

const testPutio = vi.fn();
const browsePutioFolders = vi.fn();
vi.mock('../../../../shared/utils/apiClient', () => ({
  __esModule: true,
  default: {
    testPutio: (...args: unknown[]) => testPutio(...args),
    browsePutioFolders: (...args: unknown[]) => browsePutioFolders(...args),
    createPutioFolder: vi.fn(),
  },
}));

import { PutioSettings } from '../PutioSettings';

let nextId = 1;
const setting = (key: string, value: string, isSensitive = false) =>
  ({ id: nextId++, key, value, category: 'putio_config', is_sensitive: isSensitive, description: null } as unknown as Setting);

beforeEach(() => {
  testPutio.mockReset();
  testPutio.mockResolvedValue({ success: true });
  browsePutioFolders.mockReset();
});

describe('PutioSettings card', () => {
  it('tests a saved token when the page opens and shows the account', async () => {
    testPutio.mockResolvedValue({ success: true, username: 'dave' });
    render(<PutioSettings settings={[setting('putio_oauth_token', 'saved', true)]} onSettingChange={vi.fn()} usedFor="movies" />);
    expect(await screen.findByText('Connected · dave')).toBeInTheDocument();
    expect(testPutio).toHaveBeenCalledWith(undefined);
  });

  it('tests a token typed but not saved yet', async () => {
    testPutio.mockResolvedValue({ success: true, username: 'dave' });
    render(
      <PutioSettings
        settings={[setting('putio_oauth_token', '', true)]}
        formData={{ putio_oauth_token: 'typed-token' }}
        onSettingChange={vi.fn()}
        usedFor={null}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    await waitFor(() => expect(testPutio).toHaveBeenCalledWith({ oauthToken: 'typed-token' }));
  });

  it('asks for a token before testing', async () => {
    render(<PutioSettings settings={[setting('putio_oauth_token', '', true)]} onSettingChange={vi.fn()} usedFor={null} />);
    await userEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Add your put.io OAuth token first.');
    expect(testPutio).not.toHaveBeenCalled();
  });

  it('shows put.io\'s reason when the test fails', async () => {
    testPutio.mockRejectedValue(new Error('Put.io authentication failed: invalid_grant'));
    render(
      <PutioSettings
        settings={[setting('putio_oauth_token', '', true)]}
        formData={{ putio_oauth_token: 'bad' }}
        onSettingChange={vi.fn()}
        usedFor="TV"
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('invalid_grant');
    expect(screen.getByText('Not connected')).toBeInTheDocument();
  });

  it('never shows the old on/off switch', () => {
    render(
      <PutioSettings
        settings={[setting('putio_enabled', 'true'), setting('putio_oauth_token', ''), setting('putio_download_folder', '0')]}
        onSettingChange={vi.fn()}
        usedFor={null}
      />,
    );
    expect(screen.queryByDisplayValue('true')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'put.io' })).toBeInTheDocument();
  });

  it('shows the download folder as a picker, not an id field', () => {
    render(
      <PutioSettings
        settings={[setting('putio_oauth_token', ''), setting('putio_download_folder', '0'), setting('processor_status_url', '')]}
        onSettingChange={vi.fn()}
        usedFor="movies"
      />,
    );
    expect(screen.getByTestId('putio-folder-current')).toHaveTextContent('put.io');
    expect(screen.getByRole('button', { name: 'Choose folder' })).toBeDisabled();
    expect(screen.queryByDisplayValue('0')).not.toBeInTheDocument();
    // The Downloader's settings live on their own card.
    expect(screen.queryByText(/status address/i)).not.toBeInTheDocument();
  });

  it('lets the picker browse with a token typed but not saved', async () => {
    browsePutioFolders.mockResolvedValue({ success: true, folder: { id: 0, name: '' }, path: [], folders: [] });
    render(
      <PutioSettings
        settings={[setting('putio_oauth_token', 'saved'), setting('putio_download_folder', '0')]}
        formData={{ putio_oauth_token: 'typed' }}
        onSettingChange={vi.fn()}
        usedFor="movies"
      />,
    );
    testPutio.mockResolvedValue({ success: true });
    await userEvent.click(screen.getByRole('button', { name: 'Choose folder' }));
    await waitFor(() => expect(browsePutioFolders).toHaveBeenCalledWith(0, 'typed'));
  });
});

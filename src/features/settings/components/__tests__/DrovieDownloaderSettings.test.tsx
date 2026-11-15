import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Setting } from '../../../../shared/types/settings';

const testProcessorStatus = vi.fn();
vi.mock('../../../../shared/utils/apiClient', () => ({
  __esModule: true,
  default: { testProcessorStatus: (...args: unknown[]) => testProcessorStatus(...args) },
}));
// The live panel polls on its own; it has its own tests.
vi.mock('../ProcessorStatusPanel', () => ({ ProcessorStatusPanel: () => null }));

import { DrovieDownloaderSettings } from '../DrovieDownloaderSettings';

let nextId = 1;
const setting = (key: string, value: string) =>
  ({ id: nextId++, key, value, category: 'putio_config', is_sensitive: false, description: null } as unknown as Setting);
const all = (url = '') => [
  setting('processor_status_url', url),
  setting('processor_status_enabled', 'true'),
  setting('processor_landing_timeout_minutes', '30'),
];

beforeEach(() => testProcessorStatus.mockReset());

describe('DrovieDownloaderSettings card', () => {
  it('checks the Downloader when the page opens and put.io is in use', async () => {
    testProcessorStatus.mockResolvedValue({ reachable: true, url: 'http://downloader:9494', state: 'idle', message: 'Connected. Drovie Downloader is idle.' });
    render(<DrovieDownloaderSettings settings={all()} onSettingChange={vi.fn()} usedFor="movies" />);
    expect(await screen.findByText('Connected · idle')).toBeInTheDocument();
    expect(testProcessorStatus).toHaveBeenCalledWith(undefined);
    expect(screen.getByRole('heading', { level: 3, name: 'Drovie Downloader' })).toBeInTheDocument();
  });

  it('stays quiet when put.io is not used and no address is saved', () => {
    render(<DrovieDownloaderSettings settings={all()} onSettingChange={vi.fn()} usedFor={null} />);
    expect(testProcessorStatus).not.toHaveBeenCalled();
  });

  it('links to the Downloader on GitHub', () => {
    render(<DrovieDownloaderSettings settings={all()} onSettingChange={vi.fn()} usedFor={null} />);
    const link = screen.getByRole('link', { name: /Get Drovie Downloader on GitHub/ });
    expect(link).toHaveAttribute('href', 'https://github.com/friedmad77/drovie-downloader');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('checks a saved address even when put.io is not picked yet', async () => {
    testProcessorStatus.mockResolvedValue({ reachable: true, state: 'running', message: 'ok' });
    render(<DrovieDownloaderSettings settings={all('http://nas:9494')} onSettingChange={vi.fn()} usedFor={null} />);
    expect(await screen.findByText('Connected · running')).toBeInTheDocument();
  });

  it('tests a typed address', async () => {
    testProcessorStatus.mockResolvedValue({ reachable: true, state: 'idle', message: 'ok' });
    render(
      <DrovieDownloaderSettings
        settings={all()}
        formData={{ processor_status_url: ' http://downloader:9494 ' }}
        onSettingChange={vi.fn()}
        usedFor={null}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    await waitFor(() => expect(testProcessorStatus).toHaveBeenCalledWith('http://downloader:9494'));
  });

  it('says Not connected and names the address it tried', async () => {
    testProcessorStatus.mockResolvedValue({ reachable: false, url: 'http://127.0.0.1:9494', reason: 'refused', message: 'Nothing is answering at that address.' });
    render(<DrovieDownloaderSettings settings={all()} onSettingChange={vi.fn()} usedFor="TV" />);
    expect(await screen.findByText('Not connected')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Nothing is answering at that address. (http://127.0.0.1:9494)');
  });

  it('holds the wait settings', () => {
    render(<DrovieDownloaderSettings settings={all()} onSettingChange={vi.fn()} usedFor={null} />);
    expect(screen.getByText('Wait for Drovie Downloader')).toBeInTheDocument();
  });
});

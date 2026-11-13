import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Setting } from '../../../../shared/types/settings';

const checkStoragePaths = vi.fn();
vi.mock('../../../../shared/utils/apiClient', () => ({
  __esModule: true,
  default: { checkStoragePaths: (...args: unknown[]) => checkStoragePaths(...args) },
}));

import { StorageGuide } from '../StorageGuide';

const setting = (key: string, value: string) => ({ key, value, category: 'nas_config' } as unknown as Setting);
const settings = [
  setting('nas_movies_path', '/media/Movies'),
  setting('nas_tv_path', '/media/TV'),
  setting('nas_other_path', ''),
];

describe('StorageGuide', () => {
  beforeEach(() => checkStoragePaths.mockReset());

  it('explains what storage monitoring gives you and how to mount folders from a VM', () => {
    render(<StorageGuide settings={settings} formData={{}} />);

    expect(screen.getByText(/gives you a Storage page/)).toBeInTheDocument();
    expect(screen.getByText(/Running Drovie in a VM\?/)).toBeInTheDocument();
  });

  it('checks the unsaved folder values and shows what the container can see', async () => {
    checkStoragePaths.mockResolvedValue({
      checks: [
        { library: 'movies', path: '/media/Films', ok: false, problem: "/media/Films doesn't exist in the container." },
        { library: 'tv', path: '/media/TV', ok: true, problem: null },
      ],
      detectedCapacityGb: 900,
    });
    render(<StorageGuide settings={settings} formData={{ nas_movies_path: '/media/Films' }} />);

    await userEvent.click(screen.getByRole('button', { name: 'Check folders' }));

    expect(checkStoragePaths).toHaveBeenCalledWith({ moviesPath: '/media/Films', tvPath: '/media/TV' });
    expect(await screen.findByText(/doesn't exist in the container/)).toBeInTheDocument();
    expect(screen.getByText(/Drovie can read \/media\/TV/)).toBeInTheDocument();
    // The drive-size hint only shows once every folder is readable.
    expect(screen.queryByText(/reports a drive of about/)).not.toBeInTheDocument();
  });
});

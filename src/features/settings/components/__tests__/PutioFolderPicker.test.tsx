import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const browsePutioFolders = vi.fn();
const createPutioFolder = vi.fn();
vi.mock('../../../../shared/utils/apiClient', () => ({
  __esModule: true,
  default: {
    browsePutioFolders: (...args: unknown[]) => browsePutioFolders(...args),
    createPutioFolder: (...args: unknown[]) => createPutioFolder(...args),
  },
}));

import { PutioFolderPicker } from '../PutioFolderPicker';

const root = (folders: { id: number; name: string }[]) =>
  ({ success: true, folder: { id: 0, name: '' }, path: [], folders });
const inside = (id: number, name: string, folders: { id: number; name: string }[] = []) =>
  ({ success: true, folder: { id, name }, path: [{ id, name }], folders });

beforeEach(() => {
  browsePutioFolders.mockReset();
  createPutioFolder.mockReset();
});

describe('PutioFolderPicker', () => {
  it('shows the top of the account without asking put.io', () => {
    render(<PutioFolderPicker value="0" onChange={vi.fn()} hasToken />);
    expect(screen.getByTestId('putio-folder-current')).toHaveTextContent('put.io');
    expect(browsePutioFolders).not.toHaveBeenCalled();
  });

  it('shows a saved folder as a path', async () => {
    browsePutioFolders.mockResolvedValue(inside(7, 'Drovie'));
    render(<PutioFolderPicker value="7" onChange={vi.fn()} hasToken />);
    await waitFor(() => expect(screen.getByTestId('putio-folder-current')).toHaveTextContent('put.io › Drovie'));
    expect(browsePutioFolders).toHaveBeenCalledWith(7, undefined);
  });

  it('cannot open without a token', () => {
    render(<PutioFolderPicker value="0" onChange={vi.fn()} hasToken={false} />);
    expect(screen.getByRole('button', { name: 'Choose folder' })).toBeDisabled();
    expect(screen.getByText('Add your put.io OAuth token to choose a folder.')).toBeInTheDocument();
  });

  it('browses into a folder and picks it', async () => {
    browsePutioFolders
      .mockResolvedValueOnce(root([{ id: 7, name: 'Drovie' }, { id: 9, name: 'Other' }]))
      .mockResolvedValueOnce(inside(7, 'Drovie'));
    const onChange = vi.fn();
    render(<PutioFolderPicker value="0" onChange={onChange} hasToken />);

    await userEvent.click(screen.getByRole('button', { name: 'Choose folder' }));
    await userEvent.click(await screen.findByRole('button', { name: /Drovie/ }));
    await screen.findByText('No folders in here.');
    await userEvent.click(screen.getByRole('button', { name: 'Use this folder' }));

    expect(onChange).toHaveBeenCalledWith('7');
    expect(screen.getByTestId('putio-folder-current')).toHaveTextContent('put.io › Drovie');
    expect(screen.queryByTestId('putio-folder-browser')).not.toBeInTheDocument();
  });

  it('suggests a Drovie folder at the top when there is none, then opens what it creates', async () => {
    browsePutioFolders
      .mockResolvedValueOnce(root([{ id: 9, name: 'Other' }]))
      .mockResolvedValueOnce(inside(4242, 'Drovie'));
    createPutioFolder.mockResolvedValue({ success: true, folder: { id: 4242, name: 'Drovie' } });
    const onChange = vi.fn();
    render(<PutioFolderPicker value="0" onChange={onChange} hasToken />);

    await userEvent.click(screen.getByRole('button', { name: 'Choose folder' }));
    expect(await screen.findByLabelText('New folder name')).toHaveValue('Drovie');
    await userEvent.click(screen.getByRole('button', { name: 'Create folder here' }));

    await waitFor(() => expect(createPutioFolder).toHaveBeenCalledWith('Drovie', 0, undefined));
    expect(browsePutioFolders).toHaveBeenLastCalledWith(4242, undefined);
    // Creating does not pick it; the admin still chooses.
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not suggest Drovie when it already exists', async () => {
    browsePutioFolders.mockResolvedValueOnce(root([{ id: 7, name: 'Drovie' }]));
    render(<PutioFolderPicker value="0" onChange={vi.fn()} hasToken />);
    await userEvent.click(screen.getByRole('button', { name: 'Choose folder' }));
    expect(await screen.findByLabelText('New folder name')).toHaveValue('');
    expect(screen.getByText('Drovie Downloader default')).toBeInTheDocument();
  });

  it('shows put.io\'s reason when listing fails', async () => {
    browsePutioFolders.mockRejectedValueOnce(new Error('Invalid token'));
    render(<PutioFolderPicker value="0" onChange={vi.fn()} hasToken />);
    await userEvent.click(screen.getByRole('button', { name: 'Choose folder' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid token');
  });
});

import React, { useCallback, useEffect, useState } from 'react';
import apiClient, { PutioFolderListing, PutioFolderRef } from '../../../shared/utils/apiClient';
import { FolderIcon } from '@heroicons/react/24/outline';
import { Button } from '../../../shared/components/ui/Button';

/** Drovie Downloader watches `putio:Drovie/` unless told otherwise. */
const DOWNLOADER_DEFAULT_FOLDER = 'Drovie';

interface PutioFolderPickerProps {
  /** The saved or edited folder id; "0" or empty is the top of the account. */
  value: string;
  onChange: (folderId: string) => void;
  /** A token typed into the form but not saved yet; otherwise the saved one is used. */
  oauthToken?: string;
  /** False when there is no token at all, saved or typed. */
  hasToken: boolean;
  disabled?: boolean;
  label?: string;
  description?: string;
}

const errorMessage = (err: unknown, fallback: string) =>
  err instanceof Error && err.message ? err.message : fallback;

const folderIdOf = (value: string): number => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : 0;
};

const pathLabel = (path: PutioFolderRef[]) =>
  ['put.io', ...path.map(p => p.name)].join(' › ');

/**
 * put.io's download folder as a folder picker rather than a numeric id.
 * Shows where downloads go as a path, and opens a small browser that walks
 * the account's folders, picks one, or creates a new one. Nothing is saved
 * until the page's own Save, like every other field.
 */
export const PutioFolderPicker: React.FC<PutioFolderPickerProps> = ({
  value,
  onChange,
  oauthToken,
  hasToken,
  disabled,
  label = 'put.io download folder',
  description,
}) => {
  const selectedId = folderIdOf(value);
  const [selectedPath, setSelectedPath] = useState<PutioFolderRef[] | null>(selectedId === 0 ? [] : null);
  const [pathError, setPathError] = useState<string | null>(null);

  const [open, setOpen] = useState(false);
  const [listing, setListing] = useState<PutioFolderListing | null>(null);
  const [loading, setLoading] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Show the saved folder as a path. The root needs no lookup.
  useEffect(() => {
    if (selectedId === 0) {
      setSelectedPath([]);
      setPathError(null);
      return;
    }
    if (!hasToken) return;
    let cancelled = false;
    setSelectedPath(null);
    apiClient.browsePutioFolders(selectedId, oauthToken)
      .then(result => { if (!cancelled) { setSelectedPath(result.path); setPathError(null); } })
      .catch(err => { if (!cancelled) setPathError(errorMessage(err, 'Could not look up this folder on put.io.')); });
    return () => { cancelled = true; };
  }, [selectedId, oauthToken, hasToken]);

  const browse = useCallback(async (folderId: number) => {
    setLoading(true);
    setBrowseError(null);
    setCreateError(null);
    try {
      const result = await apiClient.browsePutioFolders(folderId, oauthToken);
      setListing(result);
      const suggest = result.folder.id === 0
        && !result.folders.some(f => f.name.toLowerCase() === DOWNLOADER_DEFAULT_FOLDER.toLowerCase());
      setNewName(suggest ? DOWNLOADER_DEFAULT_FOLDER : '');
    } catch (err) {
      setBrowseError(errorMessage(err, 'Could not list your put.io folders.'));
    } finally {
      setLoading(false);
    }
  }, [oauthToken]);

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    void browse(selectedId);
  };

  const choose = () => {
    if (!listing) return;
    onChange(String(listing.folder.id));
    setSelectedPath(listing.path);
    setPathError(null);
    setOpen(false);
  };

  const create = async () => {
    const name = newName.trim();
    if (!name || !listing) return;
    setCreating(true);
    setCreateError(null);
    try {
      const result = await apiClient.createPutioFolder(name, listing.folder.id, oauthToken);
      await browse(result.folder.id);
    } catch (err) {
      setCreateError(errorMessage(err, 'Could not create the folder on put.io.'));
    } finally {
      setCreating(false);
    }
  };

  const current = selectedPath
    ? pathLabel(selectedPath)
    : pathError
      ? `Folder ${selectedId}`
      : hasToken ? 'Looking up…' : `Folder ${selectedId}`;

  return (
    <div className="space-y-2" data-testid="putio-folder-picker">
      <div className="text-sm font-medium text-white">{label}</div>
      <div className="flex flex-wrap items-center gap-3">
        <span
          data-testid="putio-folder-current"
          className="px-3 py-2 rounded-lg bg-black/30 border border-plex-gray-light text-sm text-gray-200 font-mono"
        >
          {current}
        </span>
        <Button
          onClick={toggle}
          disabled={disabled || !hasToken}
          variant="secondary"
          size="sm"
          aria-expanded={open}
        >
          {open ? 'Close' : 'Choose folder'}
        </Button>
      </div>
      {!hasToken && <p className="text-xs text-gray-400">Add your put.io OAuth token to choose a folder.</p>}
      {pathError && <p role="alert" className="text-xs text-red-300">{pathError}</p>}
      {description && <p className="text-xs text-gray-400">{description}</p>}
      <p className="text-xs text-gray-400">
        Drovie Downloader looks in a folder called <span className="font-mono">{DOWNLOADER_DEFAULT_FOLDER}</span> at
        the top of put.io unless you change its settings, so pick that one if you use it.
      </p>

      {open && (
        <div className="mt-2 rounded-lg border border-plex-gray-light bg-black/30 p-3 space-y-3" data-testid="putio-folder-browser">
          <nav aria-label="put.io folder path" className="flex flex-wrap items-center gap-1 text-sm">
            {[{ id: 0, name: 'put.io' }, ...(listing?.path ?? [])].map((crumb, i, all) => (
              <React.Fragment key={crumb.id}>
                {i > 0 && <span className="text-gray-500">›</span>}
                {i === all.length - 1 ? (
                  <span className="text-white font-medium">{crumb.name}</span>
                ) : (
                  <button type="button" className="text-plex-orange hover:underline" onClick={() => void browse(crumb.id)}>
                    {crumb.name}
                  </button>
                )}
              </React.Fragment>
            ))}
          </nav>

          {loading && <p className="text-sm text-gray-400">Loading…</p>}
          {browseError && <p role="alert" className="text-sm text-red-300">{browseError}</p>}

          {listing && !loading && (
            listing.folders.length === 0 ? (
              <p className="text-sm text-gray-400">No folders in here.</p>
            ) : (
              <ul className="max-h-56 overflow-y-auto divide-y divide-plex-gray-light/40 rounded border border-plex-gray-light/60">
                {listing.folders.map(folder => (
                  <li key={folder.id}>
                    <button
                      type="button"
                      onClick={() => void browse(folder.id)}
                      className="w-full text-left px-3 py-2 text-sm text-gray-200 hover:bg-plex-gray/60 flex items-center justify-between"
                    >
                      <span className="flex items-center gap-2"><FolderIcon className="h-4 w-4 text-gray-400" aria-hidden="true" />{folder.name}</span>
                      {folder.name === DOWNLOADER_DEFAULT_FOLDER && listing.folder.id === 0 && (
                        <span className="text-xs text-gray-400">Drovie Downloader default</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )
          )}

          {listing && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={newName}
                onChange={e => setNewName(e.target.value)}
                placeholder="New folder name"
                aria-label="New folder name"
                className="px-3 py-1.5 rounded bg-plex-gray border border-plex-gray-light text-sm text-white"
              />
              <Button onClick={() => void create()} disabled={creating || !newName.trim()} variant="secondary" size="sm">
                {creating ? 'Creating…' : 'Create folder here'}
              </Button>
              {createError && <p role="alert" className="text-sm text-red-300">{createError}</p>}
            </div>
          )}

          {listing && (
            <div className="flex items-center justify-between gap-3 border-t border-plex-gray-light/60 pt-3">
              <p className="text-xs text-gray-400">New downloads will go to <span className="font-mono">{pathLabel(listing.path)}</span>.</p>
              <Button onClick={choose} disabled={loading} size="sm">Use this folder</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

PutioFolderPicker.displayName = 'PutioFolderPicker';

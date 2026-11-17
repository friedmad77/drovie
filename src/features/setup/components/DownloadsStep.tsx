import React, { useEffect, useState } from 'react';
import { Button } from '../../../shared/components/ui/Button';
import apiClient from '../../../shared/utils/apiClient';
import type { Setting } from '../../../shared/types/settings';
import { DownloadProviderSettings } from '../../settings/components/DownloadProviderSettings';
import { ArrServerSettings } from '../../settings/components/ArrSettings';
import { PutioSettings } from '../../settings/components/PutioSettings';
import { DrovieDownloaderSettings } from '../../settings/components/DrovieDownloaderSettings';
import { isDownloaderSetting } from '../../settings/utils/drovieDownloader';
import type { IndexerChoice } from './IndexerStep';
import { DOWNLOAD_PROVIDER_KEYS, readDownloadProviders, usedForLabel } from '../../settings/utils/downloadProviders';

type Choice = 'arr' | 'putio';

// Links inside a <label> don't toggle its radio: an <a> is interactive
// content, so the click opens the page and leaves the choice alone.
const link = (href: string, text: string) => (
  <a className="text-plex-orange underline" href={href} target="_blank" rel="noreferrer">{text}</a>
);

const DROVIE_DOWNLOADER_URL = 'https://github.com/friedmad77/drovie-downloader';

const CHOICES: Array<{ id: Choice; title: string; badge: string; text: React.ReactNode }> = [
  {
    id: 'arr',
    title: 'Radarr and Sonarr',
    badge: 'Recommended',
    text: (
      <>
        Drovie adds each approved movie to {link('https://radarr.video', 'Radarr')} and each show
        to {link('https://sonarr.tv', 'Sonarr')}, and they find, download and import the files. Use
        this if you already run them.
      </>
    ),
  },
  {
    id: 'putio',
    title: 'put.io',
    badge: 'Advanced',
    text: (
      <>
        Drovie searches your indexers with {link('https://github.com/Jackett/Jackett', 'Jackett')} and
        sends a release to {link('https://put.io', 'put.io')}. Getting files from put.io into your
        library needs a sync tool on your side, such as {link(DROVIE_DOWNLOADER_URL, 'Drovie Downloader')}.
      </>
    ),
  },
];

export interface DownloadsStepProps {
  /**
   * What the Indexers step picked. Radarr and Sonarr preselect themselves here;
   * Jackett only feeds put.io (Radarr and Sonarr use their own indexers), so it
   * locks this step to put.io.
   */
  indexer?: IndexerChoice | null;
  onBack: () => void;
  /** Called after saving, with a one-line summary such as "Movies: Radarr, TV: Sonarr", and whether put.io is in use. */
  onDone: (summary: string, usesPutio: boolean) => void;
  /** "Not now": nothing downloads until it's set up in Settings. */
  onSkip: () => void;
}

const PROVIDER_NAMES: Record<string, string> = { radarr: 'Radarr', sonarr: 'Sonarr', putio: 'put.io', none: 'Off' };

/**
 * Setup wizard: what downloads approved requests (PLX-257). The same
 * "Download with" choice and download client cards as Settings › Download
 * client, saved through the same settings API. Skippable: requests still
 * work without a download client, they just wait.
 */
export const DownloadsStep: React.FC<DownloadsStepProps> = ({ indexer = null, onBack, onDone, onSkip }) => {
  const [settings, setSettings] = useState<Setting[] | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiClient.getSettings()
      .then(data => { if (!cancelled) setSettings(data as Setting[]); })
      .catch(err => { if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load settings'); });
    return () => { cancelled = true; };
  }, []);

  const change = (key: string, value: string) => setEdits(prev => ({ ...prev, [key]: value }));
  const providers = readDownloadProviders(settings ?? [], edits);
  const jackettOnly = indexer === 'jackett';
  const usesPutio = providers.movies === 'putio' || providers.tv === 'putio';
  const anyClient = providers.movies !== 'none' || providers.tv !== 'none';
  const choice: Choice | null =
    providers.movies === 'radarr' || providers.tv === 'sonarr' ? 'arr' : usesPutio ? 'putio' : null;

  const choose = (next: Choice) => {
    change(DOWNLOAD_PROVIDER_KEYS.movies, next === 'arr' ? 'radarr' : 'putio');
    change(DOWNLOAD_PROVIDER_KEYS.tv, next === 'arr' ? 'sonarr' : 'putio');
  };

  // Follow the Indexers step: Jackett means put.io for everything; Radarr and
  // Sonarr preselect themselves when nothing is chosen yet.
  useEffect(() => {
    if (!settings) return;
    const saved = readDownloadProviders(settings, {});
    if (jackettOnly) {
      if (saved.movies !== 'putio' || saved.tv !== 'putio') {
        setEdits(prev => ({ ...prev, [DOWNLOAD_PROVIDER_KEYS.movies]: 'putio', [DOWNLOAD_PROVIDER_KEYS.tv]: 'putio' }));
      }
    } else if (indexer === 'arr' && saved.movies === 'none' && saved.tv === 'none') {
      setEdits(prev => ({ ...prev, [DOWNLOAD_PROVIDER_KEYS.movies]: 'radarr', [DOWNLOAD_PROVIDER_KEYS.tv]: 'sonarr' }));
    }
  }, [settings, indexer, jackettOnly]);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const updates = Object.entries(edits).map(([key, value]) => ({ key, value }));
      if (updates.length > 0) await apiClient.updateSettings(updates);
      onDone(`Movies: ${PROVIDER_NAMES[providers.movies]}, TV: ${PROVIDER_NAMES[providers.tv]}`, usesPutio);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save download settings');
    } finally {
      setBusy(false);
    }
  };

  const ofPrefix = (prefix: string) => (settings ?? []).filter(s => s.key.startsWith(prefix));

  return (
    <>
      <h2 className="text-lg font-semibold">Downloads (optional)</h2>
      <p className="text-sm text-gray-400">
        Choose what downloads approved requests. Without one, people can still request, and the
        requests wait until you set it up in Settings › Downloads.
      </p>

      {settings === null && !error && <p className="text-sm text-gray-400">Loading…</p>}

      {settings && (
        <div className="space-y-4">
          <div className="grid gap-2 md:grid-cols-2" role="radiogroup" aria-label="Download client">
            {CHOICES.map(c => {
              const locked = jackettOnly && c.id === 'arr';
              return (
              <label
                key={c.id}
                className={`flex items-start gap-3 rounded-lg border p-3 ${
                  choice === c.id ? 'border-plex-orange bg-plex-orange/10' : 'border-gray-700 bg-plex-black/40'
                } ${locked ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
              >
                <input
                  type="radio"
                  name="download-client"
                  className="mt-1"
                  checked={choice === c.id}
                  disabled={locked}
                  onChange={() => choose(c.id)}
                  aria-label={c.title}
                />
                <span className="flex-1">
                  <span className="flex flex-wrap items-center gap-x-2">
                    <span className="font-medium">{c.title}</span>
                    <span className="text-xs text-gray-400">{c.badge}</span>
                  </span>
                  <span className="block text-sm text-gray-400">{c.text}</span>
                  {locked && (
                    <span className="block text-xs text-gray-400 mt-1">
                      They search with their own indexers, not Jackett. To use them, go back and pick Radarr and
                      Sonarr on Indexers.
                    </span>
                  )}
                </span>
              </label>
              );
            })}
          </div>

          {anyClient && (
            <>
              <DownloadProviderSettings
                settings={settings}
                formData={edits}
                onSettingChange={change}
                showReleaseRulesLink={false}
              />
              {providers.movies === 'radarr' && (
                <ArrServerSettings app="radarr" settings={ofPrefix('radarr_')} formData={edits} onSettingChange={change} usedFor="movies" />
              )}
              {providers.tv === 'sonarr' && (
                <ArrServerSettings app="sonarr" settings={ofPrefix('sonarr_')} formData={edits} onSettingChange={change} usedFor="TV" />
              )}
              {usesPutio && !jackettOnly && (
                <p role="note" className="rounded-lg border border-yellow-700/60 bg-yellow-900/20 p-3 text-sm text-yellow-100">
                  put.io finds releases with {link('https://github.com/Jackett/Jackett', 'Jackett')}, which
                  isn&apos;t set up yet. Go back to Indexers and pick Jackett, or set it up later in Settings.
                </p>
              )}
              {usesPutio && (
                <>
                  <PutioSettings
                    settings={settings.filter(s => s.category === 'putio_config')}
                    formData={edits}
                    onSettingChange={change}
                    usedFor={usedForLabel(providers.movies === 'putio', providers.tv === 'putio')}
                  />
                  <DrovieDownloaderSettings
                    settings={settings.filter(s => s.category === 'putio_config' && isDownloaderSetting(s.key))}
                    formData={edits}
                    onSettingChange={change}
                    usedFor={usedForLabel(providers.movies === 'putio', providers.tv === 'putio')}
                  />
                </>
              )}
            </>
          )}
        </div>
      )}

      {error && (
        <div role="alert" className="bg-red-900/50 border border-red-600 rounded-lg p-3 text-sm text-red-200">
          {error}
        </div>
      )}

      <div className="flex gap-3 justify-between">
        <Button variant="ghost" onClick={onBack} disabled={busy}>Back</Button>
        <div className="flex gap-3">
          <Button variant="ghost" onClick={onSkip} disabled={busy}>Not now</Button>
          <Button onClick={() => void save()} disabled={busy || settings === null || !anyClient}>
            {busy ? 'Saving…' : 'Save and continue'}
          </Button>
        </div>
      </div>
    </>
  );
};

DownloadsStep.displayName = 'DownloadsStep';

export default DownloadsStep;

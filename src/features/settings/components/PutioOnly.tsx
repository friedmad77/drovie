import React from 'react';
import { DownloadProviders, usedForLabel } from '../utils/downloadProviders';

interface PutioOnlyProps {
  providers: DownloadProviders;
  children: React.ReactNode;
}

/**
 * Wraps settings that only matter when Drovie searches for releases itself:
 * put.io mode, which searches Jackett. Radarr and Sonarr use their own
 * indexers and quality settings, so when neither media type downloads with
 * put.io the settings are shown disabled with a note saying why.
 */
export const PutioOnly: React.FC<PutioOnlyProps> = ({ providers, children }) => {
  const usedFor = usedForLabel(providers.movies === 'putio', providers.tv === 'putio');
  return (
    <div className="space-y-4">
      <p
        role="note"
        className={`text-sm rounded-md border px-3 py-2 ${
          usedFor ? 'border-gray-700 bg-gray-800/60 text-gray-300' : 'border-yellow-600/50 bg-yellow-900/20 text-yellow-200'
        }`}
      >
        {usedFor
          ? `Used with put.io (search with Jackett), which downloads ${usedFor}. Radarr and Sonarr use their own indexers and Quality settings.`
          : 'Only used with put.io (search with Jackett). Neither movies nor TV download with put.io, so these settings do nothing. Change it under Download client › Download with.'}
      </p>
      <fieldset disabled={!usedFor} aria-disabled={!usedFor} className={usedFor ? '' : 'opacity-50'}>
        {children}
      </fieldset>
    </div>
  );
};

PutioOnly.displayName = 'PutioOnly';

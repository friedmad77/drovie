import React from 'react';
import { Button } from '../../../shared/components/ui/Button';
import { UsedForBadge } from './DownloadProviderSettings';
import { ArrowTopRightOnSquareIcon } from '@heroicons/react/24/outline';

export type ClientConnection =
  | { status: 'idle' }
  | { status: 'testing' }
  | { status: 'connected'; label: string }
  | { status: 'failed'; message: string };

interface DownloadClientCardProps {
  /** Stable id for tests, e.g. "radarr". */
  id: string;
  name: string;
  /** One line under the name: what this client does. */
  summary: string;
  /** Where to get it or read about it, shown after the summary. */
  link?: { href: string; label: string };
  /** "movies", "TV", "movies and TV", or null when "Download with" doesn't pick it. */
  usedFor: string | null;
  connection: ClientConnection;
  onTest: () => void;
  disabled?: boolean;
  /** The connection fields (address, key or token). */
  connectionFields: React.ReactNode;
  /** Everything else this client needs; may differ per client. */
  children?: React.ReactNode;
}

/**
 * One download client on Settings › Download client. Radarr, Sonarr and
 * put.io all use this card so they look the same: name, "Used for" badge
 * and connection state in the header, the connection fields and a Test
 * button, then whatever options that client has.
 */
export const DownloadClientCard: React.FC<DownloadClientCardProps> = ({
  id,
  name,
  summary,
  link,
  usedFor,
  connection,
  onTest,
  disabled,
  connectionFields,
  children,
}) => (
  <section
    aria-labelledby={`download-client-${id}-title`}
    className="p-4 rounded-lg border border-plex-gray-light bg-plex-gray/30 space-y-5"
    data-testid={`download-client-${id}`}
  >
    <header className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-3">
          <h3 id={`download-client-${id}-title`} className="text-base font-semibold text-white">{name}</h3>
          <UsedForBadge label={usedFor} />
        </div>
        <p className="mt-1 text-xs text-gray-400">{summary}</p>
        {link && (
          <a
            href={link.href}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-flex items-center gap-1 text-xs text-plex-orange hover:underline"
          >
            {link.label}
            <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        )}
      </div>
      {connection.status === 'connected' && (
        <span className="shrink-0 whitespace-nowrap px-2 py-1 rounded text-xs font-medium bg-green-900/50 text-green-300 border border-green-600/30">
          Connected · {connection.label}
        </span>
      )}
      {connection.status === 'failed' && (
        <span className="shrink-0 whitespace-nowrap px-2 py-1 rounded text-xs font-medium bg-red-900/50 text-red-300 border border-red-600/30">
          Not connected
        </span>
      )}
    </header>

    {connectionFields}

    <div className="flex flex-wrap items-center gap-3">
      <Button
        onClick={onTest}
        disabled={connection.status === 'testing' || disabled}
        variant="secondary"
        size="sm"
      >
        {connection.status === 'testing' ? 'Testing…' : 'Test connection'}
      </Button>
      {connection.status === 'failed' && (
        <p role="alert" className="text-sm text-red-300">{connection.message}</p>
      )}
    </div>

    {children}
  </section>
);

DownloadClientCard.displayName = 'DownloadClientCard';

import React, { useState } from 'react';
import { CheckCircle, XCircle, HardDrive } from '../../../shared/components/ui/icons';
import { Button } from '../../../shared/components/ui/Button';
import { Card } from '../../../shared/components/ui/Card';
import apiClient, { StoragePathCheck } from '../../../shared/utils/apiClient';
import { Setting } from '../../../shared/types/settings';

interface StorageGuideProps {
  settings: Setting[];
  formData: Record<string, string>;
}

const LABELS: Record<StoragePathCheck['library'], string> = { movies: 'Movies', tv: 'TV', other: 'Other' };

/**
 * The top of Settings › Storage: what turning storage monitoring on gets you,
 * how to make the media folders visible to Drovie (including from a VM), and
 * a check that the folders entered below exist inside the container.
 */
export const StorageGuide: React.FC<StorageGuideProps> = ({ settings, formData }) => {
  const [checking, setChecking] = useState(false);
  const [checks, setChecks] = useState<StoragePathCheck[] | null>(null);
  const [detectedGb, setDetectedGb] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const current = (key: string): string =>
    (formData[key] ?? settings.find(s => s.key === key)?.value ?? '').trim();

  const runCheck = async () => {
    setChecking(true);
    setError(null);
    try {
      const otherPath = current('nas_other_path');
      const result = await apiClient.checkStoragePaths({
        moviesPath: current('nas_movies_path'),
        tvPath: current('nas_tv_path'),
        ...(otherPath ? { otherPath } : {}),
      });
      setChecks(result.checks);
      setDetectedGb(result.detectedCapacityGb);
    } catch (err) {
      setChecks(null);
      setError(err instanceof Error ? err.message : 'Could not check the folders.');
    } finally {
      setChecking(false);
    }
  };

  const allOk = checks !== null && checks.every(c => c.ok);

  return (
    <Card className="p-6 bg-plex-dark border-plex-gray-light backdrop-blur-sm shadow-lg space-y-5">
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <HardDrive className="h-5 w-5 text-cyan-400" />
          <h2 className="text-base font-semibold text-white">See where your space goes</h2>
        </div>
        <p className="text-sm text-gray-300">
          Storage monitoring gives you a Storage page in the menu, so you know when your drive is filling
          up before downloads start failing.
        </p>
        <ul className="list-disc pl-5 text-sm text-gray-300 space-y-1">
          <li>How much space your Movies, TV and other folders use, and how much is free.</li>
          <li>A timeline of used and free space, so you can see how fast your library grows.</li>
          <li>A health warning when the drive is getting full.</li>
        </ul>
        <p className="text-sm text-gray-400">
          It is optional. Requests, Plex sync and downloads work without it. Drovie only reads these
          folders and never changes them.
        </p>
      </div>

      <details className="group rounded-lg border border-plex-gray-light bg-plex-gray/30 p-4">
        <summary className="cursor-pointer text-sm font-medium text-white">
          Make your media folders visible to Drovie
        </summary>
        <div className="mt-3 space-y-3 text-sm text-gray-300">
          <p>
            Drovie runs in a Docker container, so it can only see folders that are mounted into it. The
            paths below are paths <em>inside the container</em>, not on your NAS or computer.
          </p>
          <ol className="list-decimal pl-5 space-y-2">
            <li>
              <span className="font-medium text-white">Running Drovie in a VM?</span> Mount your NAS share
              inside the VM first (for example with NFS or SMB in <code>/etc/fstab</code>), and check you can
              list your Movies and TV folders from the VM&apos;s shell with <code>ls</code>. If you
              can&apos;t see them there, Drovie can&apos;t either.
            </li>
            <li>
              In <code>docker-compose.yml</code>, under the <code>app</code> service&apos;s{' '}
              <code>volumes</code>, mount the folder that holds them, read-only:
              <pre className="mt-2 overflow-x-auto rounded bg-black/40 p-2 text-xs text-gray-200">
                - /srv/media:/media:ro
              </pre>
              Replace <code>/srv/media</code> with the path on the machine running Docker (in a VM, the
              VM&apos;s mount point).
            </li>
            <li>
              Run <code>docker compose up -d</code> so the app restarts with the mount.
            </li>
            <li>
              Enter the container paths below (with the mount above, <code>/media/Movies</code> and{' '}
              <code>/media/TV</code>) and use <span className="font-medium text-white">Check folders</span>.
            </li>
          </ol>
        </div>
      </details>

      <div className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-gray-400">
            Checks the folders entered below, including unsaved changes. Nothing is saved.
          </p>
          <Button onClick={runCheck} disabled={checking} variant="secondary" size="sm">
            {checking ? 'Checking…' : 'Check folders'}
          </Button>
        </div>

        {error && <p className="text-sm text-red-400" role="alert">{error}</p>}

        {checks && (
          <ul className="space-y-2" aria-label="Folder check results">
            {checks.map(check => (
              <li key={check.library} className="flex items-start gap-2 text-sm">
                {check.ok
                  ? <CheckCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-green-400" />
                  : <XCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-400" />}
                <span className={check.ok ? 'text-gray-200' : 'text-red-300'}>
                  <span className="font-medium">{LABELS[check.library]}:</span>{' '}
                  {check.ok ? `Drovie can read ${check.path}.` : check.problem}
                </span>
              </li>
            ))}
            {allOk && detectedGb !== null && (
              <li className="text-sm text-gray-400">
                The container reports a drive of about {detectedGb.toLocaleString()} GB. If that isn&apos;t
                your NAS&apos;s real size, enter it in Total capacity below.
              </li>
            )}
          </ul>
        )}
      </div>
    </Card>
  );
};

StorageGuide.displayName = 'StorageGuide';

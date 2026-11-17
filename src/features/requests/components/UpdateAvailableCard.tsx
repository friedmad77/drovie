import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../authentication/AuthContext';
import { apiClient } from '../../../shared/utils/apiClient';
import type { UpdatesOverview } from '../../../shared/utils/apiTypes';
import { sectionPath } from '../../settings/config/categories';
import { UPDATE_DISMISS_KEY, updateState } from '../../settings/utils/updates';

function readDismissed(): string | null {
  try { return window.localStorage.getItem(UPDATE_DISMISS_KEY); } catch { return null; }
}

/**
 * Admin-only Home card (PLX-367): a newer Drovie is out on this server's
 * channel. Hidden on a pinned server (it chose to stay put), and dismissible
 * once per version, so it isn't a standing nag. Details are in Settings › Updates.
 */
export const UpdateAvailableCard: React.FC = () => {
  const { user } = useAuth();
  const [data, setData] = useState<UpdatesOverview | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(readDismissed);

  useEffect(() => {
    if (!user?.isAdmin) return;
    let live = true;
    apiClient.getUpdates().then((d) => { if (live) setData(d); }).catch(() => { /* informational only */ });
    return () => { live = false; };
  }, [user?.isAdmin]);

  if (!user?.isAdmin || !data || data.desired.pin) return null;
  const state = updateState(data);
  if (state.kind !== 'available' || !data.check?.latest) return null;
  // Nightly moves constantly: key the dismissal on the newest commit there.
  const key = data.check.latest.commit ?? data.check.latest.version;
  if (dismissed === key) return null;

  const dismiss = () => {
    try { window.localStorage.setItem(UPDATE_DISMISS_KEY, key); } catch { /* per-viewer convenience only */ }
    setDismissed(key);
  };

  return (
    <section
      data-testid="update-available-card"
      aria-label="Update available"
      className="mr-4 sm:mr-6 lg:mr-8 rounded-xl border border-plex-orange/30 bg-plex-orange/5 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
    >
      <p className="text-sm text-white">
        {state.latest} {data.check.latest.version === 'edge' ? 'waiting' : 'is available'}.
      </p>
      <div className="flex items-center gap-4 text-sm">
        <Link to={sectionPath('system', 'updates')} className="text-plex-orange hover:underline">
          See what changed
        </Link>
        <button type="button" onClick={dismiss} className="text-gray-400 hover:text-white">
          Dismiss
        </button>
      </div>
    </section>
  );
};

UpdateAvailableCard.displayName = 'UpdateAvailableCard';

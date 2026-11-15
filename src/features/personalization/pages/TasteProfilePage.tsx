import React, { useCallback, useEffect, useState } from 'react';
import { RegenerateHeaderAction } from '../components/RegenerateTasteAction';
import { TasteProfileBody } from '../components/TasteProfileBody';
import { useRegenerateTasteProfile } from '../hooks/useRegenerateTasteProfile';
import { getTasteProfile, regenerateMyTasteProfile } from '../services/tasteApi';
import type { TasteProfileResponse } from '../types';

/** `embedded`: rendered inside the Your taste page, which supplies the page chrome and title. */
export const TasteProfilePage: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const [data, setData] = useState<TasteProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const response = await getTasteProfile();
        if (cancelled) return;
        setData(response);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        console.error('[TasteProfilePage] load failed:', err);
        setError(err instanceof Error ? err.message : 'Failed to load taste profile');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleRegenSuccess = useCallback((fresh: TasteProfileResponse) => setData(fresh), []);
  const { regenerating, regenError, regenerate } = useRegenerateTasteProfile(
    regenerateMyTasteProfile,
    handleRegenSuccess,
  );

  const content = (
    <TasteProfileBody
      data={data}
      loading={loading}
      error={error}
      title={embedded ? '' : 'Your Taste Profile'}
      headerAction={
        <RegenerateHeaderAction
          regenerating={regenerating}
          regenError={regenError}
          disabled={loading || !data}
          onClick={regenerate}
          title="Regenerate your taste portrait now"
        />
      }
    />
  );

  if (embedded) return content;

  return (
    <div
      className="min-h-screen bg-plex-black text-white px-4 sm:px-6 lg:px-8 pb-32 sm:pb-24 lg:pb-8"
      style={{ paddingTop: 'calc(var(--app-header-offset) + 1rem)' }}
    >
      <div className="max-w-3xl mx-auto">{content}</div>
    </div>
  );
};

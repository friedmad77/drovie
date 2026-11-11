import React, { useCallback, useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Card } from '../../../shared/components/ui/Card';
import { Shield } from '../../../shared/components/ui/icons';
import { RegenerateHeaderAction } from '../../personalization/components/RegenerateTasteAction';
import { TasteProfileBody } from '../../personalization/components/TasteProfileBody';
import { useRegenerateTasteProfile } from '../../personalization/hooks/useRegenerateTasteProfile';
import {
  getUserTasteProfileForAdmin,
  regenerateUserTasteProfileForAdmin,
} from '../../personalization/services/tasteApi';
import type { AdminTasteProfileResponse } from '../../personalization/types';

export const AdminUserTasteProfilePage: React.FC = () => {
  const params = useParams<{ userId: string }>();
  const userId = Number(params.userId);
  const validUserId = Number.isFinite(userId) && userId > 0;

  const [data, setData] = useState<AdminTasteProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!validUserId) {
      setError('Invalid user id');
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const response = await getUserTasteProfileForAdmin(userId);
        if (cancelled) return;
        setData(response);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        console.error('[AdminUserTasteProfilePage] load failed:', err);
        setError(err instanceof Error ? err.message : 'Failed to load taste profile');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, validUserId]);

  const regenerateFn = useCallback(
    () => regenerateUserTasteProfileForAdmin(userId),
    [userId],
  );
  const handleRegenSuccess = useCallback(
    (fresh: AdminTasteProfileResponse) => setData(fresh),
    [],
  );
  const { regenerating, regenError, regenerate } = useRegenerateTasteProfile(
    regenerateFn,
    handleRegenSuccess,
  );

  const banner = data ? (
    <Card className="p-4 border-amber-500/40 bg-amber-500/5 flex items-center gap-3">
      <Shield className="h-5 w-5 text-amber-400 flex-shrink-0" />
      <div className="text-sm">
        <span className="text-amber-200 font-medium">
          Viewing {data.targetUsername}'s profile (admin view, read-only).
        </span>
        <span className="text-gray-400 ml-2">
          <Link to="/user-admin" className="underline hover:text-white">
            Back to users
          </Link>
        </span>
      </div>
    </Card>
  ) : null;

  return (
    <div
      className="min-h-screen bg-plex-black text-white px-4 sm:px-6 lg:px-8 pb-32 sm:pb-24 lg:pb-8"
      style={{ paddingTop: 'calc(var(--app-header-offset) + 1rem)' }}
    >
      <div className="max-w-3xl mx-auto">
        <TasteProfileBody
          data={data}
          loading={loading}
          error={error}
          title={data ? `${data.targetUsername}'s Taste Profile` : 'Taste Profile'}
          banner={banner}
          headerAction={
            <RegenerateHeaderAction
              regenerating={regenerating}
              regenError={regenError}
              disabled={!validUserId || loading || !data}
              onClick={regenerate}
              title={data ? `Force-regenerate ${data.targetUsername}'s taste portrait` : 'Regenerate'}
            />
          }
        />
      </div>
    </div>
  );
};

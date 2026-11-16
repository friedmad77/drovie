import { apiClient } from '../../../shared/utils/apiClient';
import type {
  TasteSignal,
  TasteSignalKind,
  MediaType,
  ExplicitMarksResponse,
  UserTastePreferencesResponse,
  UserTastePreferencesUpdate,
  ForYouResponse,
  SurveyNextResponse,
  SurveyStatus,
  TasteProfileResponse,
  AdminTasteProfileResponse,
  RateQueueResponse,
} from '../types';

export async function postTasteSignals(signals: TasteSignal[]): Promise<{ accepted: number }> {
  return apiClient.post<{ accepted: number }>('/api/taste/signals', { signals });
}

export async function deleteTasteSignal(
  tmdbId: number,
  mediaType: MediaType = 'movie',
  kind?: TasteSignalKind
): Promise<{ deleted: number }> {
  const params = new URLSearchParams({ mediaType });
  if (kind) params.set('kind', kind);
  return apiClient.delete<{ deleted: number }>(
    `/api/taste/signals/${tmdbId}?${params.toString()}`
  );
}

export async function getExplicitMarks(
  mediaType: MediaType = 'movie'
): Promise<ExplicitMarksResponse> {
  return apiClient.get<ExplicitMarksResponse>(
    `/api/taste/explicit-marks?mediaType=${mediaType}`
  );
}

export async function getTastePreferences(): Promise<UserTastePreferencesResponse> {
  return apiClient.get<UserTastePreferencesResponse>('/api/taste/preferences');
}

export async function updateTastePreferences(
  patch: UserTastePreferencesUpdate
): Promise<UserTastePreferencesResponse> {
  return apiClient.patch<UserTastePreferencesResponse>('/api/taste/preferences', patch);
}

export async function getForYouShelves(
  limit = 10,
  options: { force?: boolean } = {}
): Promise<ForYouResponse> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (options.force) params.set('refresh', '1');
  return apiClient.get<ForYouResponse>(`/api/discover/for-you?${params.toString()}`);
}

/**
 * Watched-but-unrated titles for the "Sharpen your picks" shelf. `skip` holds
 * `${mediaType}:${tmdbId}` keys the user has passed on (kept client-side).
 */
export async function getRateQueue(limit = 12, skip: string[] = []): Promise<RateQueueResponse> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (skip.length > 0) params.set('skip', skip.join(','));
  return apiClient.get<RateQueueResponse>(`/api/taste/rate-queue?${params.toString()}`, { cache: false });
}

export async function getSurveyPair(): Promise<SurveyNextResponse> {
  // Bypass the apiClient's 5-minute GET cache — each call must return a
  // fresh pair (signals written by the previous /respond have to be
  // reflected in the next /next).
  return apiClient.get<SurveyNextResponse>('/api/taste/survey/next', { cache: false });
}

export async function postSurveyResponse(
  pickedTmdbId: number,
  droppedTmdbId: number,
  mediaType: MediaType = 'movie'
): Promise<{ accepted: boolean }> {
  return apiClient.post<{ accepted: boolean }>('/api/taste/survey/respond', {
    pickedTmdbId,
    droppedTmdbId,
    mediaType,
  });
}

export async function getSurveyStatus(): Promise<SurveyStatus> {
  return apiClient.get<SurveyStatus>('/api/taste/survey/status');
}

export async function getTasteProfile(): Promise<TasteProfileResponse> {
  return apiClient.get<TasteProfileResponse>('/api/taste/profile', { cache: false });
}

export async function getUserTasteProfileForAdmin(
  userId: number,
): Promise<AdminTasteProfileResponse> {
  return apiClient.get<AdminTasteProfileResponse>(
    `/api/taste/profile/admin/${userId}`,
    { cache: false },
  );
}

export async function regenerateMyTasteProfile(): Promise<TasteProfileResponse> {
  return apiClient.post<TasteProfileResponse>('/api/taste/profile/regenerate');
}

export async function regenerateUserTasteProfileForAdmin(
  userId: number,
): Promise<AdminTasteProfileResponse> {
  return apiClient.post<AdminTasteProfileResponse>(
    `/api/taste/profile/admin/${userId}/regenerate`,
  );
}

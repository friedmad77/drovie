/** Mirrors backend/src/features/admin/services/healthCheckService.ts (GET /api/health-checks). */
export type HealthCheckId = 'plex' | 'tmdb' | 'radarr' | 'sonarr' | 'putio' | 'jackett' | 'downloader' | 'mediaShare' | 'disk' | 'push';
export type HealthState = 'ok' | 'problem' | 'off';

export interface HealthCheckResult {
  id: HealthCheckId;
  label: string;
  state: HealthState;
  message: string;
  fixPath: string | null;
  checkedAt: string;
}

export interface HealthReport {
  checkedAt: string | null;
  checks: HealthCheckResult[];
}

export interface Setting {
  id: number;
  key: string;
  value: string | null;
  description: string | null;
  category: string;
  is_sensitive: boolean;
  created_at: string;
  updated_at: string;
}

export interface SettingUpdate {
  key: string;
  value: string;
}

export interface JackettStatus {
  enabled: boolean;
  url: string | null;
  status: string;
  version: string | null;
  indexerCount: number;
  configuredTrackers: string[];
  timeout: number;
}

export type ArrApp = 'radarr' | 'sonarr';

/** POST /api/arr/:app/test */
export interface ArrTestResult {
  success: true;
  app: ArrApp;
  url: string;
  appName: string;
  version: string;
  qualityProfiles: Array<{ id: number; name: string }>;
  rootFolders: Array<{ id: number; path: string; freeSpace?: number; accessible?: boolean }>;
  tags: Array<{ id: number; label: string }>;
}

export interface PutioStatus {
  enabled: boolean;
  configured: boolean;
  downloadFolder: string;
  autoDeleteAfterDownload: boolean;
}

export interface SchedulerStatus {
  isRunning: boolean;
  isEnabled: boolean;
  intervalMinutes: number;
}

export interface AvailabilityStatus {
  enabled: boolean;
  url: string | null;
  status: string;
  lastChecked: string | null;
  errorMessage: string | null;
}

export interface SettingsSectionProps {
  settings: Setting[];
  onSettingChange: (key: string, value: string) => void;
  loading?: boolean;
  error?: string | null;
  success?: string | null;
  formData?: { [key: string]: string };
}
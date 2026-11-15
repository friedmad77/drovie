import type { Setting } from '../../../shared/types/settings';
import { readDownloadProviders } from '../../settings/utils/downloadProviders';

/** Where an admin fixes a toggle that does nothing: Release rules or Download client. */
export type AutoApproveFix = 'release_rules' | 'download_client';

export interface AutoApproveEffect {
  /** True when turning auto-approve on for this media type changes anything. */
  applies: boolean;
  /** One sentence on what the toggle does, or why it does nothing, in the current setup. */
  explanation: string;
  fix?: AutoApproveFix;
}

const AUTO_PICK_KEYS = { movies: 'torrent_auto_pick_movies', tv: 'torrent_auto_pick_tv' } as const;

/**
 * What the per-user "Auto-approve movies/TV" toggles do with the current
 * settings (PLX-250). They matter only when Radarr/Sonarr downloads that type
 * (auto-approved requests skip the approval queue), or with put.io when
 * auto-pick is set to "Auto-approved users and admins".
 */
export function autoApproveEffect(settings: Setting[], type: 'movies' | 'tv'): AutoApproveEffect {
  const provider = readDownloadProviders(settings, {})[type];
  const label = type === 'movies' ? 'Movies' : 'TV';
  if (provider === 'radarr' || provider === 'sonarr') {
    const app = provider === 'radarr' ? 'Radarr' : 'Sonarr';
    return { applies: true, explanation: `${label}: auto-approved requests skip the approval queue and go straight to ${app}.` };
  }
  if (provider === 'none') {
    return { applies: false, explanation: `${label}: Download with is Off, so nothing downloads and there is nothing to approve.`, fix: 'download_client' };
  }
  const autoPick = settings.find(s => s.key === AUTO_PICK_KEYS[type])?.value ?? 'off';
  if (autoPick === 'auto_approved') {
    return { applies: true, explanation: `${label}: auto-pick sends the top-scoring release to put.io for auto-approved users.` };
  }
  if (autoPick === 'everyone') {
    return { applies: false, explanation: `${label}: auto-pick is on for everyone in Release rules, so this setting has no effect.`, fix: 'release_rules' };
  }
  return { applies: false, explanation: `${label}: auto-pick is off in Release rules, so an admin picks every put.io release.`, fix: 'release_rules' };
}

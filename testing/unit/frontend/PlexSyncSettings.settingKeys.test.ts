import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

/**
 * The Plex sync admin panel and the backend must agree on which settings key
 * holds the full-scan interval.
 *
 * They didn't: the panel read and wrote `plex_sync_interval_hours` while
 * plexSyncService.getFullScanInterval() read `plex_sync_full_scan_hours`.
 * Migration 141 had already deleted the former as an unused duplicate, so the
 * field displayed a hardcoded 24, editing it changed nothing, and saving the
 * panel threw "Setting not found" (settingsService.updateSetting only UPDATEs).
 *
 * Nothing in the type system connects a string key in a React component to a
 * string key in an Express service, so this is asserted against the sources.
 */

const repoRoot = resolve(__dirname, '../../..');
const read = (p: string) => readFileSync(resolve(repoRoot, p), 'utf-8');

const PANEL = 'src/features/settings/components/PlexSyncSettings.tsx';
const SERVICE = 'backend/src/features/plex/services/plexSyncService.ts';
const STATUS_ROUTE = 'backend/src/features/plex/routes/plex-sync.ts';

describe('Plex sync settings keys', () => {
  it('reads the full-scan interval from the key the backend writes it to', () => {
    const service = read(SERVICE);
    const backendKey = service.match(
      /getSetting\('(plex_sync_[a-z_]*full_scan[a-z_]*)'\)/
    )?.[1];

    expect(backendKey).toBe('plex_sync_full_scan_hours');
    expect(read(PANEL)).toContain(`publicSettings.${backendKey}`);
  });

  it('saves the full-scan interval to that same key', () => {
    const panel = read(PANEL);

    expect(panel).toMatch(/key: 'plex_sync_full_scan_hours', value: fullScanHours/);
    // The deleted duplicate must not come back as a read or a write. Matched as
    // usage rather than as a substring, so the comment explaining the history
    // can keep naming it.
    expect(panel).not.toContain('publicSettings.plex_sync_interval_hours');
    expect(panel).not.toMatch(/key: 'plex_sync_interval_hours'/);
  });

  it('agrees with the status route on the same key', () => {
    expect(read(STATUS_ROUTE)).toContain("getSetting('plex_sync_full_scan_hours')");
  });

  it('has a migration guaranteeing a row behind the key', () => {
    // updateSetting throws when the key has no row, so the panel's save depends
    // on the row existing.
    const migration = read(
      'backend/src/shared/database/db/migrations/191_ensure_plex_sync_full_scan_hours_setting.sql'
    );

    expect(migration).toContain("'plex_sync_full_scan_hours'");
    expect(migration).toMatch(/ON CONFLICT \(key\) DO NOTHING/);
  });
});

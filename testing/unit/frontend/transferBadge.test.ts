import { describe, it, expect } from 'vitest';
import { transferBadgeClasses, transferBadgeText } from '../../../src/shared/utils/transferBadge';

describe('transferBadge — plexMismatch', () => {
  it('says the Plex match is wrong, ahead of plexMissing', () => {
    expect(transferBadgeText({ isDownloaded: false, isStalled: false, plexMissing: true, plexMismatch: true }))
      .toBe('Wrong Plex match');
  });

  it('uses the amber warning treatment', () => {
    expect(transferBadgeClasses({ isDownloaded: true, isStalled: false, plexMismatch: true }))
      .toBe('bg-amber-900/50 border border-amber-600 text-amber-300');
  });

  it('keeps "Not on Plex" without a mismatch', () => {
    expect(transferBadgeText({ isDownloaded: false, isStalled: false, plexMissing: true })).toBe('Not on Plex');
  });
});

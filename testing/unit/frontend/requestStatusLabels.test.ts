import { describe, it, expect } from 'vitest';
import { REQUEST_STATUS_LABELS, requestStatusLabel } from '../../../src/shared/utils/requestStatusLabels';
import { transferBadgeText } from '../../../src/shared/utils/transferBadge';

// PLX-299: one set of plain words for request states, shared with iOS, push and email.
describe('requestStatusLabel', () => {
  it.each([
    ['pending', 'Waiting for approval'],
    ['wanted', 'Approved'],
    ['approved', 'Downloading'],
    ['acquiring', 'Downloading'],
    ['downloaded', 'Adding to Plex'],
    ['available', 'Ready to watch'],
    ['rejected', 'Declined'],
  ])('%s -> %s', (status, label) => {
    expect(requestStatusLabel(status)).toBe(label);
  });

  it('falls back for unknown or missing statuses', () => {
    expect(requestStatusLabel('some_future_status')).toBe('Unknown');
    expect(requestStatusLabel(undefined)).toBe('Unknown');
    expect(requestStatusLabel(null, 'Requested')).toBe('Requested');
  });
});

describe('transferBadgeText uses the shared words', () => {
  it('reads Adding to Plex once downloaded, Downloading while moving', () => {
    expect(transferBadgeText({ isDownloaded: true, isStalled: false })).toBe(REQUEST_STATUS_LABELS.downloaded);
    expect(transferBadgeText({ isDownloaded: false, isStalled: false })).toBe(REQUEST_STATUS_LABELS.acquiring);
    expect(transferBadgeText({ isDownloaded: false, isStalled: true })).toBe('Stalled');
  });
});

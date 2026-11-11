import { describe, it, expect } from 'vitest';
import { shouldTrackTransferForRequest } from '../../../src/shared/utils/transferLifecycle';

describe('shouldTrackTransferForRequest', () => {
  // The whole point of Task 12 Part A: put.io reporting COMPLETED is exactly
  // when the processor's final mile STARTS. The old predicate unmounted the
  // progress block there, so library_download / library_copy / plex_scan could
  // never render.
  it('keeps tracking a COMPLETED put.io transfer while the request is still acquiring', () => {
    expect(
      shouldTrackTransferForRequest({ transferStatus: 'COMPLETED', requestStatus: 'acquiring' })
    ).toBe(true);
  });

  it('keeps tracking a SEEDING transfer while the request is still acquiring', () => {
    expect(
      shouldTrackTransferForRequest({ transferStatus: 'SEEDING', requestStatus: 'acquiring' })
    ).toBe(true);
  });

  it('keeps tracking while downloading and completing', () => {
    expect(
      shouldTrackTransferForRequest({ transferStatus: 'DOWNLOADING', requestStatus: 'acquiring' })
    ).toBe(true);
    expect(
      shouldTrackTransferForRequest({ transferStatus: 'COMPLETING', requestStatus: 'acquiring' })
    ).toBe(true);
  });

  it('tracks the legacy approved status too', () => {
    expect(
      shouldTrackTransferForRequest({ transferStatus: 'COMPLETED', requestStatus: 'approved' })
    ).toBe(true);
  });

  it('stops tracking once the delayed flip lands the request on available', () => {
    expect(
      shouldTrackTransferForRequest({ transferStatus: 'COMPLETED', requestStatus: 'available' })
    ).toBe(false);
  });

  it('stops tracking on a put.io ERROR even while the request is acquiring', () => {
    expect(
      shouldTrackTransferForRequest({ transferStatus: 'ERROR', requestStatus: 'acquiring' })
    ).toBe(false);
  });

  it('does not track requests that have not reached acquiring', () => {
    expect(
      shouldTrackTransferForRequest({ transferStatus: 'DOWNLOADING', requestStatus: 'pending' })
    ).toBe(false);
    expect(
      shouldTrackTransferForRequest({ transferStatus: 'DOWNLOADING', requestStatus: 'rejected' })
    ).toBe(false);
  });

  it('is case-insensitive about the request status', () => {
    expect(
      shouldTrackTransferForRequest({ transferStatus: 'COMPLETED', requestStatus: 'ACQUIRING' })
    ).toBe(true);
  });

  it('tracks an acquiring request whose transfer status is not yet known', () => {
    expect(
      shouldTrackTransferForRequest({ transferStatus: undefined, requestStatus: 'acquiring' })
    ).toBe(true);
  });
});

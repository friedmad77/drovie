/// <reference types="jest" />

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn(), connect: jest.fn() },
}));
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: jest.fn(() => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  })),
}));

import crypto from 'crypto';
import { pool } from '../../../../shared/database/db';
import { refreshTokenService } from '../refreshTokenService';

const mockedQuery = pool.query as jest.Mock;

const hashToken = (token: string) =>
  crypto.createHash('sha256').update(token).digest('hex');

const normalize = (sql: string) => sql.replace(/\s+/g, ' ').toLowerCase();

const deviceInfo = {
  deviceId: 'device-123',
  deviceName: 'Apple TV',
  userAgent: 'PlexDrop/1.0',
  ipAddress: '10.0.0.5',
};

const daysFromNow = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d;
};

const makeTokenRow = (token: string, overrides: Record<string, unknown> = {}) => ({
  id: 42,
  user_id: 7,
  username: 'dave',
  token_hash: hashToken(token),
  device_id: deviceInfo.deviceId,
  last_used_at: new Date(),
  expires_at: daysFromNow(10),
  revoked: false,
  previous_token_hash: null,
  rotated_at: null,
  ...overrides,
});

describe('refreshTokenService.validateAndRotateToken', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedQuery.mockResolvedValue({ rows: [] });
  });

  it('returns invalid when no token matches', async () => {
    const result = await refreshTokenService.validateAndRotateToken('nope', deviceInfo);
    expect(result).toEqual({ valid: false });
  });

  it('looks up tokens by previous hash within the rotation grace window', async () => {
    await refreshTokenService.validateAndRotateToken('some-token', deviceInfo);

    const [selectSql, selectParams] = mockedQuery.mock.calls[0];
    const sql = normalize(selectSql);
    expect(sql).toContain('previous_token_hash = $1');
    expect(sql).toContain('rotated_at >');
    // 60 second grace window passed as a parameter
    expect(selectParams).toEqual([hashToken('some-token'), 60]);
  });

  it('rotates a valid token, preserving the outgoing hash and rotation time for the grace window', async () => {
    const token = 'valid-token';
    mockedQuery.mockResolvedValueOnce({ rows: [makeTokenRow(token)] });

    const result = await refreshTokenService.validateAndRotateToken(token, deviceInfo);

    expect(result.valid).toBe(true);
    expect(result.userId).toBe(7);
    expect(result.newToken).toBeDefined();

    const updateCall = mockedQuery.mock.calls.find(([q]) =>
      normalize(q).includes('update refresh_tokens') && normalize(q).includes('token_hash')
    );
    expect(updateCall).toBeDefined();
    const [updateSql, updateParams] = updateCall!;
    const sql = normalize(updateSql);
    expect(sql).toContain('previous_token_hash = $2');
    expect(sql).toContain('rotated_at = now()');
    // New hash stored, outgoing hash kept as previous for the grace window
    expect(updateParams[0]).toBe(hashToken(result.newToken!));
    expect(updateParams[1]).toBe(hashToken(token));
  });

  it('extends expiry on each successful rotation (sliding expiry)', async () => {
    const token = 'valid-token';
    mockedQuery.mockResolvedValueOnce({ rows: [makeTokenRow(token)] });

    await refreshTokenService.validateAndRotateToken(token, deviceInfo);

    const updateCall = mockedQuery.mock.calls.find(([q]) =>
      normalize(q).includes('update refresh_tokens') && normalize(q).includes('expires_at')
    );
    expect(updateCall).toBeDefined();
    const [updateSql, updateParams] = updateCall!;
    expect(normalize(updateSql)).toContain('expires_at = now() + make_interval(days => $3)');
    expect(updateParams[2]).toBe(30);
  });

  it('keeps the racing client alive: a grace-window hit rotates again and preserves the sibling token', async () => {
    // Client A refreshed with token T, got T'. Client B (or A's retry) presents T again.
    // The row's current hash is T'; the presented hash T matched via previous_token_hash.
    const presentedToken = 'original-token-T';
    const currentHashOnRow = hashToken('rotated-token-T-prime');
    mockedQuery.mockResolvedValueOnce({
      rows: [makeTokenRow(presentedToken, {
        token_hash: currentHashOnRow,
        previous_token_hash: hashToken(presentedToken),
        rotated_at: new Date(),
      })],
    });

    const result = await refreshTokenService.validateAndRotateToken(presentedToken, deviceInfo);

    expect(result.valid).toBe(true);
    expect(result.newToken).toBeDefined();

    const updateCall = mockedQuery.mock.calls.find(([q]) =>
      normalize(q).includes('update refresh_tokens') && normalize(q).includes('previous_token_hash')
    );
    // previous_token_hash must become the row's CURRENT hash (T'), not the presented
    // hash (T), so the client holding T' isn't logged out by this re-rotation.
    expect(updateCall![1][1]).toBe(currentHashOnRow);
  });

  it('does not revoke tokens unused for more than 7 days (TV apps sit idle)', async () => {
    const token = 'idle-token';
    const tenDaysAgo = daysFromNow(-10);
    mockedQuery.mockResolvedValueOnce({
      rows: [makeTokenRow(token, { last_used_at: tenDaysAgo })],
    });

    const result = await refreshTokenService.validateAndRotateToken(token, deviceInfo);

    expect(result.valid).toBe(true);
    const revokeCall = mockedQuery.mock.calls.find(([q]) =>
      normalize(q).includes('revoked = true')
    );
    expect(revokeCall).toBeUndefined();
  });

  it('revokes tokens inactive beyond 30 days', async () => {
    const token = 'stale-token';
    mockedQuery.mockResolvedValueOnce({
      rows: [makeTokenRow(token, { last_used_at: daysFromNow(-31) })],
    });

    const result = await refreshTokenService.validateAndRotateToken(token, deviceInfo);

    expect(result).toEqual({ valid: false });
    const revokeCall = mockedQuery.mock.calls.find(([q]) =>
      normalize(q).includes('revoked = true')
    );
    expect(revokeCall).toBeDefined();
  });
});

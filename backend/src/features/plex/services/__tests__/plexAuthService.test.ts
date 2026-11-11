/// <reference types="jest" />

// Mock dependencies BEFORE imports
jest.mock('../../../../shared/utils/configHelper');
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: jest.fn(() => ({
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
    status: jest.fn(),
    success: jest.fn(),
    batch: jest.fn(),
    serviceDebug: jest.fn(),
  })),
}));

import plexAuthService from '../plexAuthService';
import configHelper from '../../../../shared/utils/configHelper';

const mockConfigHelper = configHelper as jest.Mocked<typeof configHelper>;

describe('PlexAuthService.getServerInfo', () => {
  beforeEach(() => {
    mockConfigHelper.getPlexServerUrl.mockResolvedValue('http://plex.test');
    mockConfigHelper.getPlexToken.mockResolvedValue('token-abc');
    // Bypass private access to keep tests isolated — cache survives across describe blocks.
    (plexAuthService as any).serverInfoCache = null;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns machineIdentifier and friendlyName from PMS root', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        MediaContainer: {
          machineIdentifier: 'machine-1234',
          friendlyName: 'Living Room Plex'
        }
      })
    } as Response);

    const info = await plexAuthService.getServerInfo();

    expect(info).toEqual({ machineIdentifier: 'machine-1234', name: 'Living Room Plex' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('returns null when PMS is unreachable', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('connect ECONNREFUSED'));

    const info = await plexAuthService.getServerInfo();

    expect(info).toBeNull();
  });

  it('returns null when machineIdentifier is missing from response', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ MediaContainer: { friendlyName: 'No ID Here' } })
    } as Response);

    const info = await plexAuthService.getServerInfo();

    expect(info).toBeNull();
  });

  it('caches the result for 1 hour and only fetches once on repeat calls', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        MediaContainer: { machineIdentifier: 'machine-1234', friendlyName: 'Test' }
      })
    } as Response);

    await plexAuthService.getServerInfo();
    await plexAuthService.getServerInfo();
    await plexAuthService.getServerInfo();

    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

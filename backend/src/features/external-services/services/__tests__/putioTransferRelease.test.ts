jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() }
}));

jest.mock('../putioService', () => ({
  __esModule: true,
  default: { isConfigured: jest.fn(), deleteTransfer: jest.fn() }
}));

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({ debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() })
}));

import { releaseTransferIfUnused, releaseInFlightTransfers, IN_FLIGHT_STATUSES } from '../putioTransferRelease';
import { pool } from '../../../../shared/database/db';
import putioService from '../putioService';

const mockedQuery = (pool as unknown as { query: jest.Mock }).query;
const mockedDelete = putioService.deleteTransfer as jest.Mock;
const mockedConfigured = putioService.isConfigured as jest.Mock;

describe('releaseTransferIfUnused', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedConfigured.mockResolvedValue(true);
    mockedDelete.mockResolvedValue(undefined);
  });

  it('deletes the put.io transfer when no in-flight request still uses it', async () => {
    mockedQuery.mockResolvedValue({ rows: [] });

    await expect(releaseTransferIfUnused(4242)).resolves.toBe('released');

    expect(mockedDelete).toHaveBeenCalledWith(4242);
    const [sql, params] = mockedQuery.mock.calls[0];
    expect(sql).toMatch(/putio_transfer_id = \$1/);
    expect(sql).toMatch(/status = ANY\(\$2\)/);
    expect(params).toEqual([4242, IN_FLIGHT_STATUSES]);
  });

  it('keeps the transfer when a sibling request (e.g. the rest of a season pack) still uses it', async () => {
    mockedQuery.mockResolvedValue({ rows: [{ id: 7 }] });

    await expect(releaseTransferIfUnused(4242)).resolves.toBe('in_use');

    expect(mockedDelete).not.toHaveBeenCalled();
  });

  it('does nothing without a transfer id', async () => {
    await expect(releaseTransferIfUnused(null)).resolves.toBe('skipped');

    expect(mockedQuery).not.toHaveBeenCalled();
    expect(mockedDelete).not.toHaveBeenCalled();
  });

  it('does nothing when put.io is not configured', async () => {
    mockedQuery.mockResolvedValue({ rows: [] });
    mockedConfigured.mockResolvedValue(false);

    await expect(releaseTransferIfUnused(4242)).resolves.toBe('skipped');

    expect(mockedDelete).not.toHaveBeenCalled();
  });

  it('never throws when put.io refuses the delete (transfer already gone)', async () => {
    mockedQuery.mockResolvedValue({ rows: [] });
    mockedDelete.mockRejectedValue(new Error('Failed to delete transfer: not found'));

    await expect(releaseTransferIfUnused(4242)).resolves.toBe('failed');
  });

  it('never throws when the reference check fails', async () => {
    mockedQuery.mockRejectedValue(new Error('db down'));

    await expect(releaseTransferIfUnused(4242)).resolves.toBe('failed');
    expect(mockedDelete).not.toHaveBeenCalled();
  });
});

describe('releaseInFlightTransfers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedConfigured.mockResolvedValue(true);
    mockedDelete.mockResolvedValue(undefined);
    mockedQuery.mockResolvedValue({ rows: [] });
  });

  it('releases a season pack transfer shared by several deleted episodes exactly once', async () => {
    await releaseInFlightTransfers([
      { status: 'acquiring', putio_transfer_id: 4242 },
      { status: 'acquiring', putio_transfer_id: '4242' },
      { status: 'approved', putio_transfer_id: 77 }
    ]);

    expect(mockedDelete.mock.calls).toEqual([[4242], [77]]);
  });

  it('ignores rows that were not in flight or never had a transfer', async () => {
    await releaseInFlightTransfers([
      { status: 'available', putio_transfer_id: 4242 },
      { status: 'wanted', putio_transfer_id: null },
      { status: 'acquiring', putio_transfer_id: null }
    ]);

    expect(mockedQuery).not.toHaveBeenCalled();
    expect(mockedDelete).not.toHaveBeenCalled();
  });
});

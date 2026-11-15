import { resolveStatusdUrl, fetchProcessorStatus, normalizeStatusdUrl } from '../processorStatusClient';
import { isSnapshotUsable, PutioStatus } from '../../types/processorStatus';

describe('resolveStatusdUrl', () => {
  it('prefers an explicit PUTIO_STATUSD_URL', () => {
    expect(resolveStatusdUrl({ PUTIO_STATUSD_URL: 'http://example:1234' }, () => true))
      .toBe('http://example:1234');
  });

  it('ignores a blank PUTIO_STATUSD_URL', () => {
    expect(resolveStatusdUrl({ PUTIO_STATUSD_URL: '   ' }, () => false))
      .toBe('http://127.0.0.1:9494');
  });

  it('uses host.docker.internal when /.dockerenv exists', () => {
    expect(resolveStatusdUrl({}, (p) => p === '/.dockerenv'))
      .toBe('http://host.docker.internal:9494');
  });

  it('uses loopback outside a container', () => {
    expect(resolveStatusdUrl({}, () => false)).toBe('http://127.0.0.1:9494');
  });

  it('does NOT consult DOCKER_CONTAINER (unset in prod compose)', () => {
    expect(resolveStatusdUrl({ DOCKER_CONTAINER: 'true' }, () => false))
      .toBe('http://127.0.0.1:9494');
  });
});

describe('resolveStatusdUrl with a saved address', () => {
  it('prefers the saved setting over PUTIO_STATUSD_URL', () => {
    expect(resolveStatusdUrl({ PUTIO_STATUSD_URL: 'http://env:1' }, () => false, 'http://downloader:9494/'))
      .toBe('http://downloader:9494');
  });

  it('ignores a blank or invalid saved value', () => {
    expect(resolveStatusdUrl({ PUTIO_STATUSD_URL: 'http://env:1' }, () => false, '  ')).toBe('http://env:1');
    expect(resolveStatusdUrl({}, () => false, 'not a url')).toBe('http://127.0.0.1:9494');
  });
});

describe('normalizeStatusdUrl', () => {
  it('trims and drops trailing slashes', () => {
    expect(normalizeStatusdUrl(' https://dl.example/status-api// ')).toBe('https://dl.example/status-api');
  });

  it('refuses non-http schemes and garbage', () => {
    expect(normalizeStatusdUrl('ftp://x')).toBeNull();
    expect(normalizeStatusdUrl('downloader:9494x')).toBeNull();
    expect(normalizeStatusdUrl(undefined)).toBeNull();
  });
});

describe('fetchProcessorStatus', () => {
  afterEach(() => { jest.restoreAllMocks(); });

  it('returns the parsed status on 200', async () => {
    const body: PutioStatus = {
      schema: 1, generated_at: 'x', generated_epoch: 1, state: 'idle',
      paused: { active: false, until_epoch: null, reason: null },
      run: null, transfers: [],
      last_run: { at: null, at_epoch: null, outcome: null },
      errors_in_log: 0, schedule: null,
      mount: { path: '/Volumes/MediaLibrary', ok: true },
      disk: { free_bytes: 1 }, stale_seconds: 0.5,
    };
    global.fetch = jest.fn().mockResolvedValue({
      ok: true, status: 200, json: async () => body,
    }) as unknown as typeof fetch;

    const result = await fetchProcessorStatus('http://x:9494');
    expect(result).toEqual({ reachable: true, status: body });
  });

  it('classifies 503 as no_reading', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 503 }) as unknown as typeof fetch;
    expect(await fetchProcessorStatus('http://x:9494'))
      .toEqual({ reachable: false, reason: 'no_reading' });
  });

  it('classifies ECONNREFUSED as refused', async () => {
    global.fetch = jest.fn().mockRejectedValue(
      Object.assign(new Error('connect ECONNREFUSED'), { cause: { code: 'ECONNREFUSED' } })
    ) as unknown as typeof fetch;
    expect(await fetchProcessorStatus('http://x:9494'))
      .toEqual({ reachable: false, reason: 'refused' });
  });

  it('classifies an abort as timeout', async () => {
    global.fetch = jest.fn().mockRejectedValue(
      Object.assign(new Error('aborted'), { name: 'AbortError' })
    ) as unknown as typeof fetch;
    expect(await fetchProcessorStatus('http://x:9494'))
      .toEqual({ reachable: false, reason: 'timeout' });
  });
});

describe('isSnapshotUsable', () => {
  const base = { stale_seconds: 1 } as PutioStatus;

  it('accepts a fresh snapshot with no source_error', () => {
    expect(isSnapshotUsable(base)).toBe(true);
  });

  it('rejects a snapshot carrying source_error', () => {
    expect(isSnapshotUsable({ ...base, source_error: 'nas gone' })).toBe(false);
  });

  it('rejects a snapshot older than 30s', () => {
    expect(isSnapshotUsable({ ...base, stale_seconds: 31 })).toBe(false);
  });
});

import { existsSync } from 'fs';
import { ProcessorFetchResult, PutioStatus } from '../types/processorStatus';
import { stripTrailingSlashes } from '../../../shared/utils/safeText';

const DEFAULT_PORT = 9494;
export const DEFAULT_TIMEOUT_MS = 2000;

type EnvLike = Record<string, string | undefined>;

/**
 * Resolve the statusd base URL.
 *
 * Deliberately does NOT use process.env.DOCKER_CONTAINER: that flag is set in
 * docker-compose.yml but NOT in docker-compose.prod.yml, which is the file
 * production actually runs. Checking /.dockerenv is accurate in both.
 *
 * The daemon binds 127.0.0.1 on the host. A container reaches it via
 * host.docker.internal ONLY because Docker Desktop for Mac proxies the
 * connection from the host, so it arrives on loopback. On Linux this would
 * need the daemon to bind 0.0.0.0 instead.
 */
export function resolveStatusdUrl(
  env: EnvLike = process.env,
  fileExists: (p: string) => boolean = existsSync,
  saved?: string | null
): string {
  // Order: the saved setting (processor_status_url), then the environment,
  // then the guess. A saved value wins over env, as for every setting.
  const fromSetting = normalizeStatusdUrl(saved);
  if (fromSetting) return fromSetting;
  const explicit = normalizeStatusdUrl(env.PUTIO_STATUSD_URL);
  if (explicit) return explicit;
  const host = fileExists('/.dockerenv') ? 'host.docker.internal' : '127.0.0.1';
  return `http://${host}:${DEFAULT_PORT}`;
}

/**
 * Trim, drop trailing slashes (callers append `/status`), and refuse anything
 * that isn't an http(s) URL. Returns null for blank or invalid input.
 */
export function normalizeStatusdUrl(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return stripTrailingSlashes(value);
  } catch {
    return null;
  }
}

function classify(error: unknown): ProcessorFetchResult {
  const err = error as { name?: string; cause?: { code?: string }; code?: string };
  if (err?.name === 'AbortError' || err?.name === 'TimeoutError') {
    return { reachable: false, reason: 'timeout' };
  }
  const code = err?.cause?.code ?? err?.code;
  if (code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'EHOSTUNREACH') {
    return { reachable: false, reason: 'refused' };
  }
  return { reachable: false, reason: 'bad_response' };
}

/**
 * One request against /status. Never throws — every failure is a
 * `reachable: false` result, because a missing daemon is a missing VIEW,
 * never a fault in the download pipeline.
 */
export async function fetchProcessorStatus(
  baseUrl: string,
  timeoutMs: number = DEFAULT_TIMEOUT_MS
): Promise<ProcessorFetchResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${baseUrl}/status`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (response.status === 503) return { reachable: false, reason: 'no_reading' };
    if (!response.ok) return { reachable: false, reason: 'bad_response' };
    const status = (await response.json()) as PutioStatus;
    if (!status || !Array.isArray(status.transfers)) {
      return { reachable: false, reason: 'bad_response' };
    }
    return { reachable: true, status };
  } catch (error) {
    return classify(error);
  } finally {
    clearTimeout(timer);
  }
}

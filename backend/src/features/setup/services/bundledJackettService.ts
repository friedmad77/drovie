import { promises as fs } from 'fs';
import path from 'path';
import { createServiceLogger } from '../../../utils/logger';
import { stripTrailingSlashes } from '../../../shared/utils/safeText';

const logger = createServiceLogger('BundledJackett');

/**
 * The optional Jackett container from docker-compose.yml (`--profile jackett`).
 * The app reaches it by service name, and Jackett's config volume is mounted
 * read-only into the app so the API key can be picked up without the owner
 * copying it by hand. Both locations can be overridden for other layouts.
 */
const bundledUrl = () => stripTrailingSlashes(process.env.JACKETT_BUNDLED_URL || 'http://jackett:9117');
const configDir = () => process.env.JACKETT_CONFIG_DIR || '/jackett-config';
const uiPort = () => {
  const port = parseInt(process.env.JACKETT_UI_PORT ?? '', 10);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : 9117;
};

const PROBE_TIMEOUT_MS = 3000;

export interface BundledJackettStatus {
  /** Something answered at the bundled address. */
  found: boolean;
  /** The bundled address, e.g. http://jackett:9117. */
  url: string;
  /** The API key could be read from the shared config volume. */
  apiKeyFound: boolean;
  /** Indexers configured in Jackett, or null when that couldn't be checked. */
  indexerCount: number | null;
  /** Host port Jackett's own web page is published on, for the owner's browser. */
  uiPort: number;
}

/** Jackett's API key from ServerConfig.json, or null. The key never leaves the backend. */
export async function readBundledApiKey(): Promise<string | null> {
  // linuxserver/jackett keeps it under /config/Jackett; other images at the root.
  for (const file of [path.join(configDir(), 'Jackett', 'ServerConfig.json'), path.join(configDir(), 'ServerConfig.json')]) {
    try {
      const parsed: unknown = JSON.parse(await fs.readFile(file, 'utf8'));
      const key = (parsed as { APIKey?: unknown })?.APIKey;
      if (typeof key === 'string' && key.trim()) return key.trim();
    } catch {
      // Missing or unreadable: try the next location.
    }
  }
  return null;
}

async function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    return await fetch(url, { signal: controller.signal, redirect: 'manual' });
  } finally {
    clearTimeout(timer);
  }
}

/** Look for the bundled Jackett. Never throws: anything unreachable reads as "not found". */
export async function detectBundledJackett(): Promise<BundledJackettStatus> {
  const url = bundledUrl();
  const status: BundledJackettStatus = { found: false, url, apiKeyFound: false, indexerCount: null, uiPort: uiPort() };
  const apiKey = await readBundledApiKey();
  status.apiKeyFound = !!apiKey;

  if (apiKey) {
    try {
      const response = await fetchWithTimeout(`${url}/api/v2.0/indexers?configured=true&apikey=${encodeURIComponent(apiKey)}`);
      if (response.ok) {
        const indexers: unknown = await response.json();
        status.found = true;
        if (Array.isArray(indexers)) {
          status.indexerCount = indexers.filter(i => (i as { configured?: unknown })?.configured !== false).length;
        }
        return status;
      }
    } catch (error) {
      logger.debug(`Bundled Jackett did not answer the indexer check: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // No key, or the key was refused: is anything listening at all?
  try {
    const response = await fetchWithTimeout(`${url}/UI/Login`);
    status.found = response.status > 0 && response.status < 500;
  } catch {
    status.found = false;
  }
  return status;
}

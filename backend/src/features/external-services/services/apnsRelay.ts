// Client for the Drovie push relay (PLX-240, plex-request/push-relay/).
//
// Apple only accepts pushes to the App Store build of Drovie for Plex when
// they're signed with a key from the account that owns the app, which a
// self-hosted server doesn't have. In relay mode this server hands its iOS
// pushes to the relay, which signs and forwards them. Each install registers
// once and keeps its credentials as settings.
//
// What crosses the wire is deliberately boring: a generic alert plus an
// encrypted blob only the user's device can open (see apnsPayloadCrypto.ts).

import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';
import { stripTrailingSlashes } from '../../../shared/utils/safeText';

const logger = createServiceLogger('APNsRelay');

export const DEFAULT_RELAY_URL = 'https://push.drovie.app';
/** The relay only signs for this topic; it is not configurable server-side. */
export const RELAY_BUNDLE_ID = 'com.plexdrop.mobile';
export const RELAY_BATCH_SIZE = 100;
const REQUEST_TIMEOUT_MS = 15_000;

export const RELAY_SETTING_KEYS = {
  enabled: 'apns_relay_enabled',
  installId: 'apns_relay_install_id',
  secret: 'apns_relay_secret',
} as const;

export interface RelayNotification {
  deviceToken: string;
  isProduction: boolean;
  payload: Record<string, unknown>;
}

export interface RelayResult {
  /** Apple's HTTP status; 0 when the relay couldn't reach Apple. */
  status: number;
  reason?: string;
}

export type RelayBatchOutcome =
  | { kind: 'sent'; results: RelayResult[] }
  /** The whole batch was refused or never arrived; nothing was sent. */
  | { kind: 'failed'; status: number; error: string };

interface Credentials {
  installId: string;
  secret: string;
}

export function relayUrl(env: NodeJS.ProcessEnv = process.env): string {
  return stripTrailingSlashes(env.APNS_RELAY_URL?.trim() || DEFAULT_RELAY_URL);
}

async function readSetting(key: string): Promise<string | null> {
  const result = await pool.query('SELECT value FROM settings WHERE key = $1', [key]);
  const value = result.rows[0]?.value;
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

async function writeSetting(key: string, value: string): Promise<void> {
  await pool.query(
    `UPDATE settings SET value = $1, updated_at = CURRENT_TIMESTAMP WHERE key = $2`,
    [value, key]
  );
}

/**
 * The relay is opt-in (PLX-240): the setup wizard asks, and Settings › Push has
 * a switch. Only an explicit 'true' turns it on; a missing row or a failed read
 * leaves it off, so a server never contacts the relay without the admin agreeing.
 */
export async function isRelayEnabled(): Promise<boolean> {
  try {
    const value = await readSetting(RELAY_SETTING_KEYS.enabled);
    return value?.toLowerCase() === 'true';
  } catch (err) {
    logger.warn(`Could not read ${RELAY_SETTING_KEYS.enabled}; leaving the push relay off: ${String(err)}`);
    return false;
  }
}

export async function setRelayEnabledSetting(enabled: boolean): Promise<void> {
  await writeSetting(RELAY_SETTING_KEYS.enabled, enabled ? 'true' : 'false');
}

/** The last time this server tried to reach the relay, for the Status page. */
export interface RelayAttempt {
  at: Date;
  ok: boolean;
  /** HTTP status, or 0 when the relay could not be reached. */
  status: number;
  error?: string;
}

export class ApnsRelayClient {
  private credentials: Credentials | null = null;
  private lastAttempt: RelayAttempt | null = null;
  private registering: Promise<Credentials | null> | null = null;
  private lastFailureLogAt = 0;

  constructor(
    private readonly baseUrl: string,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  get url(): string {
    return this.baseUrl;
  }

  isRegistered(): boolean {
    return this.credentials !== null;
  }

  /**
   * How the last registration or push went. Read by the health check, which
   * must never contact the relay itself: every self-hosted server polling it
   * every five minutes would be load for nothing.
   */
  getLastAttempt(): RelayAttempt | null {
    return this.lastAttempt;
  }

  private record(ok: boolean, status: number, error?: string): void {
    this.lastAttempt = { at: new Date(), ok, status, ...(error ? { error } : {}) };
  }

  /**
   * Load credentials saved by an earlier registration, without contacting the
   * relay. Boot calls this so the Push page can show usage for an install
   * that already exists; only a real send registers a new one (PLX-240).
   */
  async loadSaved(): Promise<boolean> {
    if (this.credentials) return true;
    const [installId, secret] = await Promise.all([
      readSetting(RELAY_SETTING_KEYS.installId),
      readSetting(RELAY_SETTING_KEYS.secret),
    ]);
    if (!installId || !secret) return false;
    this.credentials = { installId, secret };
    return true;
  }

  /**
   * Load saved credentials, registering a new install if there are none.
   * Concurrent callers share one registration. Returns null when the relay
   * can't be reached; the next send tries again.
   */
  async ensureRegistered(): Promise<Credentials | null> {
    if (this.credentials) return this.credentials;
    if (!this.registering) {
      this.registering = this.loadOrRegister().finally(() => {
        this.registering = null;
      });
    }
    return this.registering;
  }

  private async loadOrRegister(): Promise<Credentials | null> {
    const [installId, secret] = await Promise.all([
      readSetting(RELAY_SETTING_KEYS.installId),
      readSetting(RELAY_SETTING_KEYS.secret),
    ]);
    if (installId && secret) {
      this.credentials = { installId, secret };
      return this.credentials;
    }

    const res = await this.request('/v1/register', { method: 'POST' });
    if (!res || res.status !== 201) {
      this.record(false, res?.status ?? 0, res ? `HTTP ${res.status}` : 'relay unreachable');
      this.logFailure(`registration failed (${res ? `HTTP ${res.status}` : 'unreachable'})`);
      return null;
    }
    const body = (await res.json().catch(() => null)) as Partial<Credentials> | null;
    if (!body?.installId || !body?.secret) {
      this.record(false, res.status, 'registration returned no credentials');
      this.logFailure('registration returned no credentials');
      return null;
    }
    await writeSetting(RELAY_SETTING_KEYS.installId, body.installId);
    await writeSetting(RELAY_SETTING_KEYS.secret, body.secret);
    this.credentials = { installId: body.installId, secret: body.secret };
    logger.info(`Registered with the push relay as install ${body.installId}`);
    return this.credentials;
  }

  /** Send up to RELAY_BATCH_SIZE notifications in one request. */
  async send(notifications: RelayNotification[]): Promise<RelayBatchOutcome> {
    const creds = await this.ensureRegistered();
    if (!creds) return { kind: 'failed', status: 0, error: 'relay unreachable' };

    const res = await this.request('/v1/push', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${creds.installId}.${creds.secret}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        notifications: notifications.map((n) => ({ platform: 'apns', ...n })),
      }),
    });
    if (!res) {
      this.record(false, 0, 'relay unreachable');
      this.logFailure('push failed (relay unreachable)');
      return { kind: 'failed', status: 0, error: 'relay unreachable' };
    }

    const body = (await res.json().catch(() => null)) as
      | { results?: RelayResult[]; error?: string; message?: string }
      | null;
    if (res.status === 200 && Array.isArray(body?.results) && body.results.length === notifications.length) {
      this.record(true, 200);
      return { kind: 'sent', results: body.results };
    }

    // 401: the relay no longer knows this install (wiped or rotated). Forget
    // the credentials so the next send registers afresh.
    if (res.status === 401) {
      this.credentials = null;
      await writeSetting(RELAY_SETTING_KEYS.installId, '').catch(() => undefined);
      await writeSetting(RELAY_SETTING_KEYS.secret, '').catch(() => undefined);
    }
    const error = body?.error ?? `HTTP ${res.status}`;
    this.record(false, res.status, error);
    this.logFailure(`push refused: ${error}${body?.message ? ` (${body.message})` : ''}`);
    return { kind: 'failed', status: res.status, error };
  }

  /** Install state as the relay sees it, for the Push settings page. */
  async getInstallStatus(): Promise<{ disabled: boolean; usedToday: number; dailyCap: number } | null> {
    if (!this.credentials) return null;
    const res = await this.request('/v1/install', {
      method: 'GET',
      headers: { authorization: `Bearer ${this.credentials.installId}.${this.credentials.secret}` },
    });
    if (!res) return null;
    if (res.status === 403) return { disabled: true, usedToday: 0, dailyCap: 0 };
    if (res.status !== 200) return null;
    const body = (await res.json().catch(() => null)) as
      | { usedToday?: number; dailyCap?: number }
      | null;
    return { disabled: false, usedToday: body?.usedToday ?? 0, dailyCap: body?.dailyCap ?? 0 };
  }

  private async request(path: string, init: RequestInit): Promise<Response | null> {
    try {
      return await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      logger.debug(`Relay request ${path} failed: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  // An unreachable relay would otherwise log once per notification for the
  // whole outage. The inbox row is written regardless, so once a minute is
  // enough to say pushes are being dropped.
  private logFailure(message: string): void {
    const now = Date.now();
    if (now - this.lastFailureLogAt < 60_000) return;
    this.lastFailureLogAt = now;
    logger.warn(`Push relay ${message}; iOS pushes are being dropped (in-app inbox is unaffected)`);
  }
}

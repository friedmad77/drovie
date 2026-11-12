// Apple Push Notification service (APNs) for native iOS clients. Two providers
// run side-by-side — sandbox (debug builds) and production (TestFlight + App
// Store) — selected per device by the `is_production` flag the iOS client
// stamped at subscribe time.

import fs from 'fs';
import apn from '@parse/node-apn';
import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';
import type { NotificationType, PushNotificationPayload } from './pushNotificationService';
import { toAppUrl } from '../../../shared/utils/basePath';

const logger = createServiceLogger('APNs');
const DEVICE_TOKEN_REGEX = /^[a-fA-F0-9]{40,200}$/;

export function isValidDeviceToken(value: unknown): value is string {
  return typeof value === 'string' && DEVICE_TOKEN_REGEX.test(value);
}

// node-apn reports two disjoint failure shapes: an Apple rejection carries
// `status` + `response.reason`, while a session/connect failure carries only
// `error` — a VError wrapping the underlying cause. Logging just the former
// renders every connect failure as "status=n/a reason=unknown", which says
// nothing about why delivery broke. Walk the cause chain for the errno codes
// (ENETUNREACH, ECONNRESET, …) that actually name the fault.
export function describeApnsError(err: unknown): string {
  const parts: string[] = [];
  const seen = new Set<unknown>();
  let current: unknown = err;

  while (current instanceof Error && !seen.has(current)) {
    seen.add(current);
    const code = (current as NodeJS.ErrnoException).code;
    parts.push(code ? `${current.message} (${code})` : current.message);
    // VError exposes its cause as a method; native errors use a property.
    const cause = (current as { cause?: unknown }).cause;
    current = typeof cause === 'function' ? (cause as () => unknown).call(current) : cause;
  }

  return parts.join(' <- ') || 'none';
}

export interface ApnsSubscription {
  deviceToken: string;
  bundleId: string;
  isProduction: boolean;
  userIdInt: number;
  username: string;
  userAgent?: string;
}

export interface ApnsStatus {
  /** At least one provider is live, so iOS pushes are being sent. */
  ready: boolean;
  bundleId: string | null;
  sandbox: boolean;
  production: boolean;
  /** Env var names still needed, e.g. APNS_TEAM_ID or "APNS_KEY_ID_PROD". */
  missing: string[];
  devices: {
    total: number;
    production: number;
    sandbox: number;
    /** Registered or re-registered by the app in the last 7 days. */
    active: number;
  };
}

interface SubscriptionFilter {
  notificationType: NotificationType;
  userId?: number;
  adminOnly?: boolean;
}

// A provider that stops talking to Apple stays broken for the life of the
// process: node-apn only re-establishes its session when it has flagged it
// closed or destroyed, and its heartbeat ping logs failures without acting on
// them. Rebuilding the provider is the reliable recovery, so a batch that fails
// without ever hearing from Apple gets one rebuild-and-retry. The cooldown
// keeps a genuine Apple outage from rebuilding on every notification.
const PROVIDER_REBUILD_COOLDOWN_MS = 30_000;

interface SendAttempt {
  ok: boolean;
  /** No status and no reason — Apple never answered, so suspect the provider. */
  connectionFailure: boolean;
}

class ApnsService {
  private devProvider: apn.Provider | null = null;
  private prodProvider: apn.Provider | null = null;
  private bundleId: string | null = null;
  private teamId: string | null = null;
  private lastRebuildAt = 0;
  /**
   * Per environment: a send that is establishing this provider's HTTP/2 session,
   * or one that already has. Present means concurrent sends are safe; absent
   * means the next send must go alone. Dropped when the provider is rebuilt.
   */
  private readonly sessionGates = new Map<boolean, Promise<void>>();

  async initialize(): Promise<void> {
    const teamId = process.env.APNS_TEAM_ID?.trim();
    const bundleId = process.env.APNS_BUNDLE_ID?.trim();

    if (!teamId || !bundleId) {
      logger.warn('APNs disabled — set APNS_TEAM_ID and APNS_BUNDLE_ID to enable');
      return;
    }

    this.bundleId = bundleId;
    this.teamId = teamId;
    this.sessionGates.clear();
    this.devProvider = this.tryBuildProvider(teamId, false);
    this.prodProvider = this.tryBuildProvider(teamId, true);

    if (!this.devProvider && !this.prodProvider) {
      logger.warn(
        'APNs disabled — at least one of APNS_KEY_ID_DEV+APNS_KEY_P8_DEV or ' +
          'APNS_KEY_ID_PROD+APNS_KEY_P8_PROD must be set'
      );
      return;
    }
    if (!this.devProvider) {
      logger.warn('APNs sandbox/dev provider not configured — debug-build tokens will be skipped');
    }
    if (!this.prodProvider) {
      logger.warn('APNs production provider not configured — TestFlight/App Store tokens will be skipped');
    }

    logger.info(
      `APNs initialized (bundle=${bundleId}, dev=${this.devProvider ? 'on' : 'off'}, prod=${this.prodProvider ? 'on' : 'off'})`
    );
  }

  private tryBuildProvider(teamId: string, production: boolean): apn.Provider | null {
    const suffix = production ? 'PROD' : 'DEV';
    const keyId = process.env[`APNS_KEY_ID_${suffix}`]?.trim();
    const keyP8 = process.env[`APNS_KEY_P8_${suffix}`];
    const keyPath = process.env[`APNS_KEY_PATH_${suffix}`]?.trim();

    if (!keyId || (!keyP8 && !keyPath)) return null;

    let key: Buffer | string;
    if (keyP8) {
      key = keyP8.replace(/\\n/g, '\n');
    } else {
      try {
        key = fs.readFileSync(keyPath!);
      } catch (err) {
        logger.error(`APNs ${suffix} disabled — failed to read key at ${keyPath}:`, err);
        return null;
      }
    }

    try {
      return new apn.Provider({
        token: { key, keyId, teamId },
        production,
      });
    } catch (err) {
      logger.error(`Failed to initialize APNs ${suffix} provider:`, err);
      return null;
    }
  }

  /**
   * What an admin needs to see on the Push page: whether iOS push is live, and
   * which env vars are still missing when it isn't. Names only — never values.
   */
  async getStatus(env: NodeJS.ProcessEnv = process.env): Promise<ApnsStatus> {
    const has = (name: string) => Boolean(env[name]?.trim());
    const missing: string[] = [];
    if (!has('APNS_TEAM_ID')) missing.push('APNS_TEAM_ID');
    if (!has('APNS_BUNDLE_ID')) missing.push('APNS_BUNDLE_ID');
    const sandbox = this.devProvider !== null;
    const production = this.prodProvider !== null;
    if (!production) {
      if (!has('APNS_KEY_ID_PROD')) missing.push('APNS_KEY_ID_PROD');
      if (!has('APNS_KEY_P8_PROD') && !has('APNS_KEY_PATH_PROD')) missing.push('APNS_KEY_P8_PROD');
    }

    const devices = { total: 0, production: 0, sandbox: 0, active: 0 };
    try {
      const result = await pool.query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE is_production)::int AS production,
                COUNT(*) FILTER (WHERE NOT is_production)::int AS sandbox,
                COUNT(*) FILTER (WHERE updated_at > NOW() - INTERVAL '7 days')::int AS active
           FROM apns_subscriptions`
      );
      Object.assign(devices, result.rows[0] ?? {});
    } catch (err) {
      logger.error('Failed to count APNs subscriptions:', err);
    }

    return { ready: this.isReady(), bundleId: this.bundleId, sandbox, production, missing, devices };
  }

  isReady(): boolean {
    return this.bundleId !== null && (this.devProvider !== null || this.prodProvider !== null);
  }

  async saveSubscription(sub: ApnsSubscription): Promise<boolean> {
    try {
      await pool.query(
        `INSERT INTO apns_subscriptions
           (user_id_int, username, device_token, bundle_id, is_production, user_agent, last_used_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())
         ON CONFLICT (device_token) DO UPDATE SET
           user_id_int   = EXCLUDED.user_id_int,
           username      = EXCLUDED.username,
           bundle_id     = EXCLUDED.bundle_id,
           is_production = EXCLUDED.is_production,
           user_agent    = COALESCE(EXCLUDED.user_agent, apns_subscriptions.user_agent),
           updated_at    = NOW(),
           last_used_at  = NOW()`,
        [sub.userIdInt, sub.username, sub.deviceToken, sub.bundleId, sub.isProduction, sub.userAgent ?? null]
      );
      return true;
    } catch (err) {
      logger.error('Failed to save APNs subscription:', err);
      return false;
    }
  }

  async removeSubscription(deviceToken: string, userIdInt?: number): Promise<boolean> {
    try {
      const result =
        userIdInt !== undefined
          ? await pool.query(
              'DELETE FROM apns_subscriptions WHERE device_token = $1 AND user_id_int = $2',
              [deviceToken, userIdInt]
            )
          : await pool.query('DELETE FROM apns_subscriptions WHERE device_token = $1', [deviceToken]);
      return (result.rowCount ?? 0) > 0;
    } catch (err) {
      logger.error('Failed to remove APNs subscription:', err);
      return false;
    }
  }

  // Resolves device subscriptions matching the recipient filter, with the same
  // notification-preference rules used by web push (NULL → opted-in default).
  // The notificationType column name is interpolated; the NotificationType
  // string union keeps that safe.
  private async fetchSubscriptions(filter: SubscriptionFilter): Promise<ApnsSubscription[]> {
    const conditions: string[] = [
      `(unp.${filter.notificationType} IS NULL OR unp.${filter.notificationType} = true)`,
    ];
    const params: unknown[] = [];
    if (filter.userId !== undefined) {
      params.push(filter.userId);
      conditions.push(`s.user_id_int = $${params.length}`);
    }
    if (filter.adminOnly) {
      conditions.push('u.is_admin = true');
    }

    const result = await pool.query(
      `SELECT s.device_token, s.bundle_id, s.is_production, s.user_id_int, s.username
         FROM apns_subscriptions s
         JOIN users u ON u.id = s.user_id_int
         LEFT JOIN user_notification_preferences unp ON unp.user_id = s.user_id_int
        WHERE ${conditions.join(' AND ')}`,
      params
    );
    return result.rows.map((r) => ({
      deviceToken: r.device_token,
      bundleId: r.bundle_id,
      isProduction: r.is_production,
      userIdInt: r.user_id_int,
      username: r.username,
    }));
  }

  async sendToUser(
    userId: number,
    notificationType: NotificationType,
    payload: PushNotificationPayload
  ): Promise<{ sent: number; failed: number }> {
    if (!this.isReady()) return { sent: 0, failed: 0 };
    const subs = await this.fetchSubscriptions({ notificationType, userId });
    return this.dispatch(subs, payload);
  }

  async sendBroadcast(
    notificationType: NotificationType,
    payload: PushNotificationPayload,
    options?: { adminOnly?: boolean }
  ): Promise<{ sent: number; failed: number }> {
    if (!this.isReady()) return { sent: 0, failed: 0 };
    const subs = await this.fetchSubscriptions({ notificationType, adminOnly: options?.adminOnly });
    return this.dispatch(subs, payload);
  }

  // Public so tests/admin tooling can target a specific token directly.
  async sendToToken(sub: ApnsSubscription, payload: PushNotificationPayload): Promise<boolean> {
    return (await this.attemptSend(sub, payload)).ok;
  }

  private async attemptSend(
    sub: ApnsSubscription,
    payload: PushNotificationPayload
  ): Promise<SendAttempt> {
    // Both guards return before the gate: a send that never reaches the network
    // must not be mistaken for the one establishing the session.
    if (!this.bundleId || sub.bundleId !== this.bundleId) return { ok: false, connectionFailure: false };

    const provider = sub.isProduction ? this.prodProvider : this.devProvider;
    if (!provider) return { ok: false, connectionFailure: false };

    const topic = this.bundleId;
    return this.withEstablishedSession(sub.isProduction, () =>
      this.performSend(provider, topic, sub, payload)
    );
  }

  /**
   * Hold sends back until this environment's provider has an HTTP/2 session.
   *
   * node-apn guards session creation with a plain `if (!this.session) await
   * this.connect()`, which is not atomic: fire N sends at a cold provider and
   * every one of them starts its own connect. Apple's sandbox gateway responds
   * by killing the session with PROTOCOL_ERROR and refusing the losing streams,
   * so the whole batch fails — then the next batch starts cold and repeats it.
   * (The production gateway tolerates the race, which is why this only ever bit
   * debug builds.)
   *
   * So the first send goes alone and everything else waits for it. Once it has
   * finished, the session exists and the gate stays open — later sends resolve
   * against it immediately and run concurrently. The gate lives on the provider
   * rather than on a batch, so sends from separate notifications can't race
   * each other either.
   */
  private async withEstablishedSession(
    production: boolean,
    send: () => Promise<SendAttempt>
  ): Promise<SendAttempt> {
    for (;;) {
      const gate = this.sessionGates.get(production);
      if (!gate) break;
      await gate;
      // A gate that opened without establishing anything is removed by its own
      // send. If it's still here, the session exists and this send can proceed;
      // if not, loop and take its place rather than racing the other waiters.
      if (this.sessionGates.get(production) === gate) return send();
    }

    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    // Set synchronously, before the first await, so a concurrent send arriving
    // in the meantime waits on this gate instead of opening a second one.
    this.sessionGates.set(production, gate);

    try {
      const attempt = await send();
      if (attempt.connectionFailure) this.sessionGates.delete(production);
      return attempt;
    } catch (err) {
      this.sessionGates.delete(production);
      throw err;
    } finally {
      open();
    }
  }

  private async performSend(
    provider: apn.Provider,
    topic: string,
    sub: ApnsSubscription,
    payload: PushNotificationPayload
  ): Promise<SendAttempt> {
    const note = new apn.Notification();
    note.topic = topic;
    note.alert = { title: payload.title, body: payload.body };
    note.sound = 'default';
    note.pushType = 'alert';
    note.mutableContent = true;
    note.payload = {
      type: payload.type,
      tag: payload.tag,
      url: toAppUrl(payload.url),
      requestId: payload.requestId,
      posterUrl: payload.posterUrl,
    };

    if (payload.posterUrl) {
      logger.debug(`APNs payload includes posterUrl for request ${payload.requestId ?? '?'}`);
    }

    try {
      const res = await provider.send(note, sub.deviceToken);
      if (res.sent.length > 0) return { ok: true, connectionFailure: false };

      const failure = res.failed[0];
      const reason = failure?.response?.reason;
      const status = failure?.status;
      if (reason === 'BadDeviceToken' || reason === 'Unregistered' || status === 410) {
        logger.info(
          `APNs token invalid (${reason ?? status}) — removing subscription for ${sub.deviceToken.slice(0, 8)}…`
        );
        await this.removeSubscription(sub.deviceToken);
        return { ok: false, connectionFailure: false };
      }

      logger.warn(
        `APNs send failed: status=${status ?? 'n/a'} reason=${reason ?? 'unknown'} ` +
          `error=${describeApnsError(failure?.error)} ` +
          `env=${sub.isProduction ? 'prod' : 'dev'} token=${sub.deviceToken.slice(0, 8)}…`
      );
      // Apple answering at all — with any status or reason — means the provider
      // is healthy and the token or payload is at fault. Silence means it isn't.
      return { ok: false, connectionFailure: !status && !reason };
    } catch (err) {
      logger.error('APNs send threw:', err);
      return { ok: false, connectionFailure: true };
    }
  }

  /**
   * Discard and rebuild the provider for one environment. Returns false when
   * the rebuild could not produce a provider, in which case the existing one is
   * kept — a stale provider still beats no provider at all.
   */
  private rebuildProvider(production: boolean): boolean {
    if (!this.teamId) return false;

    const rebuilt = this.tryBuildProvider(this.teamId, production);
    if (!rebuilt) return false;

    const stale = production ? this.prodProvider : this.devProvider;
    if (production) {
      this.prodProvider = rebuilt;
    } else {
      this.devProvider = rebuilt;
    }
    // The replacement has no session yet, so the next send must establish one.
    this.sessionGates.delete(production);

    // Best-effort teardown of the connection we just replaced.
    void Promise.resolve(stale?.shutdown()).catch((err) =>
      logger.debug(`Shutting down replaced APNs ${production ? 'prod' : 'dev'} provider failed: ${err}`)
    );

    logger.info(`Rebuilt APNs ${production ? 'prod' : 'dev'} provider after connection failure`);
    return true;
  }

  private async dispatch(
    subs: ApnsSubscription[],
    payload: PushNotificationPayload
  ): Promise<{ sent: number; failed: number }> {
    if (subs.length === 0) return { sent: 0, failed: 0 };

    // Safe to fan out: withEstablishedSession holds these back until the
    // provider's session exists.
    const attempts = await Promise.all(subs.map((s) => this.attemptSend(s, payload)));
    await this.retryConnectionFailures(subs, payload, attempts);

    const results = attempts.map((a) => a.ok);
    const sent = results.filter(Boolean).length;
    if (sent > 0) {
      // One UPDATE for the whole batch instead of per-send, keeps the broadcast
      // path from dog-piling the apns_subscriptions row writes.
      const sentTokens = subs.filter((_, i) => results[i]).map((s) => s.deviceToken);
      await pool.query(
        'UPDATE apns_subscriptions SET last_used_at = NOW() WHERE device_token = ANY($1::text[])',
        [sentTokens]
      );
    }
    return { sent, failed: results.length - sent };
  }

  /**
   * Rebuild each environment whose sends went unanswered, then retry just those
   * subscriptions once, mutating `attempts` in place. One retry per batch: if
   * the fresh provider is silent too, the fault is Apple or the network, and
   * hammering it would only stall the notification path.
   */
  private async retryConnectionFailures(
    subs: ApnsSubscription[],
    payload: PushNotificationPayload,
    attempts: SendAttempt[]
  ): Promise<void> {
    const stalled = subs
      .map((sub, i) => ({ sub, i }))
      .filter(({ i }) => attempts[i].connectionFailure);
    if (stalled.length === 0) return;

    const now = Date.now();
    if (now - this.lastRebuildAt < PROVIDER_REBUILD_COOLDOWN_MS) {
      logger.warn(
        `${stalled.length} APNs send(s) unanswered; skipping provider rebuild (cooled down ${PROVIDER_REBUILD_COOLDOWN_MS}ms)`
      );
      return;
    }
    this.lastRebuildAt = now;

    const rebuilt = new Map<boolean, boolean>();
    for (const { sub } of stalled) {
      if (!rebuilt.has(sub.isProduction)) {
        rebuilt.set(sub.isProduction, this.rebuildProvider(sub.isProduction));
      }
    }

    const retryable = stalled.filter(({ sub }) => rebuilt.get(sub.isProduction));
    if (retryable.length === 0) return;

    const retries = await Promise.all(retryable.map(({ sub }) => this.attemptSend(sub, payload)));
    retryable.forEach(({ i }, n) => {
      attempts[i] = retries[n];
    });

    const recovered = retries.filter((r) => r.ok).length;
    logger.info(`APNs retry after provider rebuild: ${recovered}/${retryable.length} delivered`);
  }

  async shutdown(): Promise<void> {
    await Promise.all([this.devProvider?.shutdown(), this.prodProvider?.shutdown()]);
    this.devProvider = null;
    this.prodProvider = null;
  }
}

const apnsService = new ApnsService();
export default apnsService;

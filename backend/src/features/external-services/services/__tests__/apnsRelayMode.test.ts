// Relay mode (PLX-240): a server with no APNS_* key sends iOS pushes through
// the Drovie push relay, sealed so the relay sees only a generic alert.

jest.mock("@parse/node-apn", () => {
  class FakeProvider {
    send = jest.fn();
    shutdown = jest.fn();
  }
  return {
    __esModule: true,
    default: { Notification: class {}, Provider: FakeProvider },
  };
});

const settings = new Map<string, string>();
const removedTokens: string[] = [];
let subscriptionRows: any[] = [];

// jest.config resets mock implementations before every test, so the fake is
// a plain function installed in beforeEach.
async function fakeQuery(sql: string, params: unknown[] = []) {
  if (sql.startsWith("SELECT value FROM settings")) {
    const value = settings.get(params[0] as string);
    return { rows: value === undefined ? [] : [{ value }] };
  }
  if (sql.startsWith("UPDATE settings")) {
    settings.set(params[1] as string, params[0] as string);
    return { rows: [], rowCount: 1 };
  }
  if (sql.includes("FROM apns_subscriptions s"))
    return { rows: subscriptionRows };
  if (sql.startsWith("DELETE FROM apns_subscriptions")) {
    removedTokens.push(params[0] as string);
    return { rows: [], rowCount: 1 };
  }
  return { rows: [], rowCount: 0 };
}

jest.mock("../../../../shared/database/db", () => ({
  pool: { query: jest.fn() },
}));

import crypto from "crypto";
import apnsService from "../apnsService";
import { pool } from "../../../../shared/database/db";
import { openNotification } from "../apnsPayloadCrypto";
import type { PushNotificationPayload } from "../pushNotificationService";

const TOKEN_A = "a".repeat(64);
const TOKEN_B = "b".repeat(64);
const KEY = crypto.randomBytes(32);

type Call = { url: string; init: RequestInit };
let calls: Call[];
let pushResponder: (body: any) => { status: number; json: unknown };

function jsonResponse(status: number, body: unknown) {
  return { status, json: async () => body } as unknown as globalThis.Response;
}

function row(
  token: string,
  key: Buffer | null,
  bundle = "com.plexdrop.mobile",
) {
  return {
    device_token: token,
    bundle_id: bundle,
    is_production: true,
    user_id_int: 1,
    username: "dave",
    encryption_key: key ? key.toString("base64") : null,
  };
}

const payload: PushNotificationPayload = {
  title: "The Matrix is ready",
  body: "Requested by dave",
  type: "media_available",
  tag: "media-available-1",
  url: "/movie/603",
  requestId: 42,
  posterUrl: "https://image.tmdb.org/t/p/w500/x.jpg",
};

beforeEach(async () => {
  (pool.query as jest.Mock).mockImplementation(fakeQuery);
  settings.clear();
  settings.set("apns_relay_enabled", "true");
  removedTokens.length = 0;
  subscriptionRows = [];
  calls = [];
  pushResponder = (body) => ({
    status: 200,
    json: { results: body.notifications.map(() => ({ status: 200 })) },
  });
  delete process.env.APNS_TEAM_ID;
  delete process.env.APNS_BUNDLE_ID;
  process.env.APNS_RELAY_URL = "https://relay.test/";
  jest.spyOn(global, "fetch").mockImplementation((async (
    url: string,
    init: RequestInit,
  ) => {
    calls.push({ url, init });
    if (url.endsWith("/v1/register"))
      return jsonResponse(201, {
        installId: "i".repeat(32),
        secret: "s".repeat(64),
      });
    if (url.endsWith("/v1/push")) {
      const r = pushResponder(JSON.parse(init.body as string));
      return jsonResponse(r.status, r.json);
    }
    return jsonResponse(404, {});
  }) as unknown as typeof fetch);
  await apnsService.initialize();
});

afterEach(() => jest.restoreAllMocks());

const pushCalls = () => calls.filter((c) => c.url.endsWith("/v1/push"));
const sentNotifications = () =>
  JSON.parse(pushCalls()[0].init.body as string).notifications;

it("stays off without the admin's opt-in and contacts nothing", async () => {
  settings.set("apns_relay_enabled", "false");
  await apnsService.initialize();
  expect(apnsService.getMode()).toBe("off");
  expect(apnsService.isRelayAvailable()).toBe(true);
  expect((await apnsService.getStatus()).relayAvailable).toBe(true);
  settings.delete("apns_relay_enabled");
  await apnsService.initialize();
  expect(apnsService.getMode()).toBe("off");
  subscriptionRows = [row(TOKEN_A, KEY)];
  await apnsService.sendToUser(1, "notify_on_my_requests", payload);
  expect(calls).toHaveLength(0);
});

it("turns the relay on and off without a restart", async () => {
  await apnsService.setRelayEnabled(false);
  expect(settings.get("apns_relay_enabled")).toBe("false");
  expect(apnsService.getMode()).toBe("off");
  await apnsService.setRelayEnabled(true);
  expect(settings.get("apns_relay_enabled")).toBe("true");
  expect(apnsService.getMode()).toBe("relay");
  expect(calls).toHaveLength(0);
});

it("does not contact the relay at boot or when there is no iOS device", async () => {
  expect(apnsService.getMode()).toBe("relay");
  await new Promise((r) => setImmediate(r));
  subscriptionRows = [];
  await apnsService.sendToUser(1, "notify_on_my_requests", payload);
  expect(calls).toHaveLength(0);
});

it("reuses saved credentials at boot without registering again", async () => {
  settings.set("apns_relay_install_id", "i".repeat(32));
  settings.set("apns_relay_secret", "s".repeat(64));
  await apnsService.initialize();
  await new Promise((r) => setImmediate(r));
  subscriptionRows = [row(TOKEN_A, KEY)];
  await apnsService.sendToUser(1, "notify_on_my_requests", payload);
  expect(calls.filter((c) => c.url.endsWith("/v1/register"))).toHaveLength(0);
  expect(pushCalls()).toHaveLength(1);
});

it("enters relay mode without APNS_* vars and registers once, saving the credentials", async () => {
  expect(apnsService.getMode()).toBe("relay");
  expect(apnsService.isReady()).toBe(true);
  subscriptionRows = [row(TOKEN_A, KEY)];
  await apnsService.sendToUser(1, "notify_on_my_requests", payload);
  await apnsService.sendToUser(1, "notify_on_my_requests", payload);

  expect(
    calls.filter((c) => c.url === "https://relay.test/v1/register"),
  ).toHaveLength(1);
  expect(settings.get("apns_relay_install_id")).toBe("i".repeat(32));
  expect(
    (pushCalls()[0].init.headers as Record<string, string>).authorization,
  ).toBe(`Bearer ${"i".repeat(32)}.${"s".repeat(64)}`);
});

it("sends only a generic alert plus ciphertext the device key opens", async () => {
  subscriptionRows = [row(TOKEN_A, KEY)];
  const result = await apnsService.sendToUser(
    1,
    "notify_on_my_requests",
    payload,
  );
  expect(result).toEqual({ sent: 1, failed: 0 });

  const [n] = sentNotifications();
  const wire = JSON.stringify(n);
  expect(wire).not.toContain("Matrix");
  expect(wire).not.toContain("dave");
  expect(wire).not.toContain("tmdb");
  expect(n.payload.aps["mutable-content"]).toBe(1);
  expect(openNotification(n.payload.enc, KEY)).toMatchObject({
    title: "The Matrix is ready",
    body: "Requested by dave",
    requestId: 42,
    posterUrl: "https://image.tmdb.org/t/p/w500/x.jpg",
  });
});

it("a device with no key (older app) gets the generic alert and nothing else", async () => {
  subscriptionRows = [row(TOKEN_A, null)];
  await apnsService.sendToUser(1, "notify_on_my_requests", payload);
  const [n] = sentNotifications();
  expect(Object.keys(n.payload)).toEqual(["aps"]);
});

it("prunes tokens Apple rejects, as reported through the relay", async () => {
  subscriptionRows = [row(TOKEN_A, KEY), row(TOKEN_B, KEY)];
  pushResponder = () => ({
    status: 200,
    json: {
      results: [{ status: 200 }, { status: 410, reason: "Unregistered" }],
    },
  });
  const result = await apnsService.sendBroadcast(
    "notify_on_my_requests",
    payload,
  );
  expect(result).toEqual({ sent: 1, failed: 1 });
  expect(removedTokens).toEqual([TOKEN_B]);
});

it("skips devices from another bundle without asking the relay", async () => {
  subscriptionRows = [row(TOKEN_A, KEY, "com.example.other")];
  const result = await apnsService.sendBroadcast(
    "notify_on_my_requests",
    payload,
  );
  expect(result).toEqual({ sent: 0, failed: 1 });
  expect(pushCalls()).toHaveLength(0);
});

it("an unreachable relay fails the batch without throwing or pruning", async () => {
  subscriptionRows = [row(TOKEN_A, KEY)];
  pushResponder = () => ({ status: 503, json: { error: "relay_disabled" } });
  const result = await apnsService.sendToUser(
    1,
    "notify_on_my_requests",
    payload,
  );
  expect(result).toEqual({ sent: 0, failed: 1 });
  expect(removedTokens).toEqual([]);
});

it("forgets credentials the relay no longer accepts, so the next send re-registers", async () => {
  subscriptionRows = [row(TOKEN_A, KEY)];
  pushResponder = () => ({ status: 401, json: { error: "unauthorized" } });
  await apnsService.sendToUser(1, "notify_on_my_requests", payload);
  expect(settings.get("apns_relay_install_id")).toBe("");

  pushResponder = (body) => ({
    status: 200,
    json: { results: body.notifications.map(() => ({ status: 200 })) },
  });
  await apnsService.sendToUser(1, "notify_on_my_requests", payload);
  expect(calls.filter((c) => c.url.endsWith("/v1/register"))).toHaveLength(2);
});

it("stays off when an admin turned the relay off", async () => {
  settings.set("apns_relay_enabled", "false");
  await apnsService.initialize();
  expect(apnsService.getMode()).toBe("off");
  expect(apnsService.isReady()).toBe(false);
});

it("reports relay mode with no missing env vars on the status page", async () => {
  const status = await apnsService.getStatus({} as NodeJS.ProcessEnv);
  expect(status.mode).toBe("relay");
  expect(status.missing).toEqual([]);
  expect(status.relay).toMatchObject({ url: "https://relay.test" });
});

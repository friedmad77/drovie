/// <reference types="jest" />

/**
 * The optional Jackett container: found by service name, API key read from
 * its config volume (mounted read-only into the app), indexers counted. The
 * key itself never leaves the backend.
 */

import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() }),
}));

import { detectBundledJackett, readBundledApiKey } from '../bundledJackettService';

const json = (body: unknown, status = 200) =>
  ({ ok: status < 400, status, json: async () => body }) as unknown as globalThis.Response;

describe('bundledJackettService', () => {
  const savedEnv = { ...process.env };
  const savedFetch = global.fetch;
  let dir: string;
  let fetchMock: jest.Mock;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'jackett-'));
    process.env.JACKETT_CONFIG_DIR = dir;
    delete process.env.JACKETT_BUNDLED_URL;
    delete process.env.JACKETT_UI_PORT;
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  afterAll(() => {
    process.env = savedEnv;
    global.fetch = savedFetch;
  });

  const writeConfig = async (rel: string, body: unknown) => {
    await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await fs.writeFile(path.join(dir, rel), typeof body === 'string' ? body : JSON.stringify(body));
  };

  it("reads the key from the linuxserver layout, then the config root", async () => {
    expect(await readBundledApiKey()).toBeNull();
    await writeConfig('ServerConfig.json', { APIKey: 'root-key' });
    expect(await readBundledApiKey()).toBe('root-key');
    await writeConfig('Jackett/ServerConfig.json', { APIKey: 'lsio-key' });
    expect(await readBundledApiKey()).toBe('lsio-key');
  });

  it('ignores an unreadable config', async () => {
    await writeConfig('Jackett/ServerConfig.json', 'not json');
    expect(await readBundledApiKey()).toBeNull();
  });

  it('finds the bundled Jackett and counts configured indexers, without returning the key', async () => {
    await writeConfig('Jackett/ServerConfig.json', { APIKey: 'secret-key' });
    process.env.JACKETT_UI_PORT = '9200';
    fetchMock.mockResolvedValue(json([{ id: 'a', configured: true }, { id: 'b', configured: true }]));

    const status = await detectBundledJackett();

    expect(status).toEqual({ found: true, url: 'http://jackett:9117', apiKeyFound: true, indexerCount: 2, uiPort: 9200 });
    expect(fetchMock.mock.calls[0][0]).toBe('http://jackett:9117/api/v2.0/indexers?configured=true&apikey=secret-key');
    expect(JSON.stringify(status)).not.toContain('secret-key');
  });

  it('reports a running Jackett whose key could not be read', async () => {
    fetchMock.mockResolvedValue(json({}, 200));
    expect(await detectBundledJackett()).toMatchObject({ found: true, apiKeyFound: false, indexerCount: null });
    expect(fetchMock.mock.calls[0][0]).toBe('http://jackett:9117/UI/Login');
  });

  it('reports nothing found when nothing answers', async () => {
    await writeConfig('Jackett/ServerConfig.json', { APIKey: 'k' });
    fetchMock.mockRejectedValue(new Error('getaddrinfo ENOTFOUND jackett'));
    expect(await detectBundledJackett()).toMatchObject({ found: false, apiKeyFound: true, indexerCount: null, uiPort: 9117 });
  });

  it('honours a custom address', async () => {
    process.env.JACKETT_BUNDLED_URL = 'http://indexers:9117/';
    fetchMock.mockRejectedValue(new Error('down'));
    expect((await detectBundledJackett()).url).toBe('http://indexers:9117');
  });
});

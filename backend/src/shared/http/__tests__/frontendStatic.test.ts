/// <reference types="jest" />

/**
 * Express serving the web app in the single image (PLX-213). These pin what
 * nginx used to guarantee: SPA fallback, cache rules the update modal and the
 * service worker rely on, the base-path redirect and API rewrite, and that the
 * API is never shadowed by index.html.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import request from 'supertest';
import { basePathApiRewrite, createFrontendRouter, renderIndexHtml, resolveFrontendDir } from '../frontendStatic';

let dist: string;

beforeAll(() => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'frontend-dist-'));
  fs.mkdirSync(path.join(dist, 'assets'));
  fs.mkdirSync(path.join(dist, 'app'));
  fs.writeFileSync(
    path.join(dist, 'index.html'),
    '<!doctype html><html><head><title>app</title><script src="./assets/index-abc123.js"></script></head><body></body></html>',
  );
  fs.writeFileSync(path.join(dist, 'app', 'index.html'), '<!doctype html><title>marketing</title>');
  fs.writeFileSync(path.join(dist, 'assets', 'index-abc123.js'), 'console.log(1)');
  fs.writeFileSync(path.join(dist, 'sw.js'), 'self.addEventListener("fetch",()=>{})');
  fs.writeFileSync(path.join(dist, 'version.json'), '{"hash":"x"}');
  fs.writeFileSync(path.join(dist, 'manifest.json'), '{}');
});

afterAll(() => {
  fs.rmSync(dist, { recursive: true, force: true });
});

function app(base: string) {
  const a = express();
  a.use(basePathApiRewrite(base));
  a.get('/api/ping', (req, res) => res.json({ ok: true, url: req.url }));
  a.post('/api/echo', express.json(), (req, res) => res.json(req.body));
  a.get('/health', (_req, res) => res.json({ status: 'ok' }));
  a.use(createFrontendRouter(dist, base));
  return a;
}

describe('resolveFrontendDir', () => {
  it('finds a build with an index.html', () => {
    expect(resolveFrontendDir({ FRONTEND_DIST_DIR: dist })).toBe(dist);
  });

  it('returns null when there is no build, which keeps production unchanged', () => {
    expect(resolveFrontendDir({}, path.join(os.tmpdir(), 'no-such-frontend'))).toBeNull();
  });
});

describe.each([
  ['root', ''],
  ['sub-path', '/plex'],
])('frontend router at the %s', (_label, base) => {
  const at = (p: string) => `${base}${p}`;

  it('serves index.html at the base, never cached, with the security headers', async () => {
    const res = await request(app(base)).get(at('/'));

    expect(res.status).toBe(200);
    expect(res.text).toContain('<title>app</title>');
    expect(res.headers['cache-control']).toBe('no-cache, no-store, must-revalidate');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
  });

  it('falls back to index.html for client routes', async () => {
    const res = await request(app(base)).get(at('/movie/550?from=search'));

    expect(res.status).toBe(200);
    expect(res.text).toContain('<title>app</title>');
  });

  it('serves the marketing page from its own index', async () => {
    const res = await request(app(base)).get(at('/app/'));
    expect(res.text).toContain('<title>marketing</title>');
    expect(res.text).not.toContain('<base');
  });

  // PLX-364: the image builds with relative asset URLs, so every index.html
  // the server sends must carry the base path, or a deep link's ./assets/x.js
  // resolves under the route instead of the base.
  it.each([['/'], ['/index.html'], ['/movie/550']])('writes <base href> into index.html at %s', async (p) => {
    const res = await request(app(base)).get(at(p));
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.headers['cache-control']).toBe('no-cache, no-store, must-revalidate');
    expect(res.text).toContain(`<head>\n    <base href="${base}/" />`);
  });

  it('answers HEAD for the app root', async () => {
    const res = await request(app(base)).head(at('/'));
    expect(res.status).toBe(200);
  });

  it('caches hashed assets for a year', async () => {
    const res = await request(app(base)).get(at('/assets/index-abc123.js'));

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('404s a missing asset instead of answering it with HTML', async () => {
    const res = await request(app(base)).get(at('/assets/index-old999.js'));
    expect(res.status).toBe(404);
  });

  it('never caches sw.js and lets it control the base path', async () => {
    const res = await request(app(base)).get(at('/sw.js'));

    expect(res.headers['cache-control']).toBe('no-cache, no-store, must-revalidate');
    expect(res.headers['service-worker-allowed']).toBe(`${base}/`);
  });

  it('never caches version.json', async () => {
    const res = await request(app(base)).get(at('/version.json'));
    expect(res.headers['cache-control']).toBe('no-cache, no-store, must-revalidate');
  });

  it('leaves the API and health check to the backend', async () => {
    const a = app(base);
    await expect(request(a).get('/api/ping')).resolves.toMatchObject({ status: 200, body: { ok: true } });
    await expect(request(a).get('/health')).resolves.toMatchObject({ status: 200, body: { status: 'ok' } });
    const missing = await request(a).get('/api/does-not-exist');
    expect(missing.status).toBe(404);
    expect(missing.text).not.toContain('<title>app</title>');
  });

  it('does not answer non-GET requests with the app', async () => {
    const res = await request(app(base)).post(at('/movie/550'));
    expect(res.status).toBe(404);
  });
});

describe('sub-path specifics', () => {
  it('redirects the bare base to its trailing-slash form, keeping the query', async () => {
    const res = await request(app('/plex')).get('/plex?x=1');

    expect(res.status).toBe(301);
    expect(res.headers.location).toBe('/plex/?x=1');
  });

  it('rewrites the API under the base path to /api', async () => {
    const a = app('/plex');
    const get = await request(a).get('/plex/api/ping?x=1');
    expect(get.body).toEqual({ ok: true, url: '/api/ping?x=1' });

    const post = await request(a).post('/plex/api/echo').send({ hello: 'world' });
    expect(post.body).toEqual({ hello: 'world' });
  });

  it('does not rewrite a path that only starts with the same letters', async () => {
    const res = await request(app('/plex')).get('/plexapi/ping');
    expect(res.status).toBe(404);
  });

  it('does not serve the app outside the base path', async () => {
    const res = await request(app('/plex')).get('/movie/550');
    expect(res.status).toBe(404);
  });
});

describe('renderIndexHtml', () => {
  it('puts the base tag first in <head>, before any relative URL', () => {
    const out = renderIndexHtml('<html><head lang="en"><link href="./a.css"></head></html>', '/drovie');
    expect(out.indexOf('<base href="/drovie/" />')).toBeLessThan(out.indexOf('./a.css'));
    expect(out).toContain('<head lang="en">');
  });

  it('uses / at the root', () => {
    expect(renderIndexHtml('<head></head>', '')).toContain('<base href="/" />');
  });

  it('escapes the base so it cannot break out of the attribute', () => {
    const out = renderIndexHtml('<head></head>', '/a"><script>x</script>');
    expect(out).not.toContain('<script>');
    expect(out).toContain('&quot;&gt;&lt;script&gt;');
  });

  it('leaves a page that already has a <base> alone', () => {
    const html = '<head><base href="/x/"></head>';
    expect(renderIndexHtml(html, '/drovie')).toBe(html);
  });

  it('does not mistake <header> for <head>', () => {
    const out = renderIndexHtml('<header></header>', '/d');
    expect(out.startsWith('<base href="/d/" />')).toBe(true);
  });
});

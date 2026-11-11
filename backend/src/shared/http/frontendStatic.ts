/**
 * Serve the built web app from Express (PLX-213, single app image).
 *
 * The self-hosted image ships the frontend build next to the backend, so one
 * container answers both the SPA and `/api`, with no nginx. Dave's production
 * stack keeps its own nginx frontend: its backend image has no frontend build,
 * so `resolveFrontendDir` finds nothing and none of this is mounted.
 *
 * What nginx used to do, and what this replaces:
 *  - serve `dist/` under the base path, with `index.html` as the SPA fallback;
 *  - cache hashed assets for a year and never cache `index.html`, `sw.js` or
 *    `version.json` (the update modal and the service worker depend on that);
 *  - send `Service-Worker-Allowed` so the worker can control the base path;
 *  - redirect `/plex` to `/plex/`;
 *  - set the security headers helmet deliberately leaves to nginx;
 *  - forward `/plex/api/...` to `/api/...`.
 */
import fs from 'fs';
import path from 'path';
import express, { NextFunction, Request, Response, Router } from 'express';
import compression from 'compression';
import { getBasePath } from '../utils/basePath';

/** The same policy nginx-prod.conf sends, so the app behaves identically. */
export const FRONTEND_SECURITY_HEADERS: Record<string, string> = {
  'X-Frame-Options': 'SAMEORIGIN',
  'X-XSS-Protection': '0',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer-when-downgrade',
  'Content-Security-Policy':
    "default-src 'self' https: data: blob: 'unsafe-inline'; connect-src 'self' https:; img-src 'self' https: data:; script-src 'self' 'unsafe-inline' 'unsafe-eval'",
};

const NO_STORE = 'no-cache, no-store, must-revalidate';

/** Paths the SPA fallback must never answer, relative to the origin. */
const BACKEND_PREFIXES = ['/api/', '/api', '/health'];

/**
 * Where the frontend build lives: `FRONTEND_DIST_DIR`, else `public/` beside
 * the compiled backend (`/app/public` in the image). Null when there is no
 * `index.html` there, which is the normal case in development and in Dave's
 * production backend image.
 */
export function resolveFrontendDir(
  env: NodeJS.ProcessEnv = process.env,
  defaultDir: string = path.resolve(__dirname, '../../../public'),
): string | null {
  const dir = env.FRONTEND_DIST_DIR?.trim() || defaultDir;
  return fs.existsSync(path.join(dir, 'index.html')) ? dir : null;
}

function isBackendPath(urlPath: string): boolean {
  return BACKEND_PREFIXES.some(p => urlPath === p || (p.endsWith('/') && urlPath.startsWith(p)));
}

/**
 * Rewrite `${base}/api/...` to `/api/...`, so a proxy (or a browser) that sends
 * the API under the base path reaches the same routes. A no-op at the root.
 * Mount before the rate limiter and the routers.
 */
export function basePathApiRewrite(base: string = getBasePath()) {
  const prefix = `${base}/api`;
  return (req: Request, _res: Response, next: NextFunction) => {
    if (base && (req.url === prefix || req.url.startsWith(`${prefix}/`) || req.url.startsWith(`${prefix}?`))) {
      req.url = req.url.slice(base.length);
    }
    next();
  };
}

function setStaticHeaders(res: Response, filePath: string) {
  for (const [name, value] of Object.entries(FRONTEND_SECURITY_HEADERS)) {
    res.setHeader(name, value);
  }
  const name = path.basename(filePath);
  const inAssets = filePath.split(path.sep).includes('assets');
  if (name === 'sw.js' || name === 'version.json' || name.endsWith('.html')) {
    res.setHeader('Cache-Control', NO_STORE);
  } else if (name === 'manifest.json' || name.endsWith('.webmanifest')) {
    res.setHeader('Cache-Control', 'public, max-age=3600');
  } else if (inAssets) {
    // Vite fingerprints everything under assets/.
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } else {
    // Unhashed public files (static/images, icons): cache, but revalidate.
    res.setHeader('Cache-Control', 'public, max-age=86400');
  }
}

/**
 * Router that serves the SPA under `base`. Mount it after every API router:
 * it answers only GET/HEAD under the base path and passes everything else on.
 */
export function createFrontendRouter(distDir: string, base: string = getBasePath()): Router {
  const router = express.Router();
  const mount = base || '/';
  const indexHtml = path.join(distDir, 'index.html');

  if (base) {
    // Express matches '/plex' and '/plex/' alike, so compare the raw path.
    router.get(base, (req, res, next) => {
      const [rawPath, query] = req.originalUrl.split(/\?(.*)/s, 2);
      if (rawPath !== base) return next();
      res.redirect(301, `${base}/${query !== undefined ? `?${query}` : ''}`);
    });
  }

  router.use(mount, (req, res, next) => {
    if (isBackendPath(req.originalUrl.split('?')[0])) return next();
    if (path.basename(req.path) === 'sw.js') {
      res.setHeader('Service-Worker-Allowed', `${base}/`);
    }
    next();
  });

  router.use(mount, compression(), express.static(distDir, {
    index: 'index.html',
    redirect: true,
    fallthrough: true,
    setHeaders: setStaticHeaders,
  }));

  // SPA fallback: any other GET/HEAD under the base path renders the app.
  router.use(mount, (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const originalPath = req.originalUrl.split('?')[0];
    if (isBackendPath(originalPath)) return next();
    // A missing file with an extension (an old hashed chunk, a typo'd image)
    // is a real 404, not a route: answering it with HTML breaks module loads.
    if (path.extname(req.path)) return next();
    setStaticHeaders(res, indexHtml);
    res.sendFile(indexHtml);
  });

  return router;
}

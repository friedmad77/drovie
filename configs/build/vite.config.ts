import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Normalize VITE_BASE_PATH to Vite's `base` form: leading and trailing slash.
 * Unset or blank means the domain root. Dave's production build passes
 * `/drovie/` (deployment/docker/Dockerfile.prod).
 *
 * `./` builds with relative asset URLs, so one build works under any base
 * path. The single app image (root Dockerfile) does this, and the backend
 * writes `<base href>` into index.html from `BASE_PATH` at runtime (PLX-364,
 * backend/src/shared/http/frontendStatic.ts).
 */
const normalizeBasePath = (raw: string | undefined): string => {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || trimmed === '/') return '/';
  if (trimmed === './' || trimmed === '.') return './';
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
};

// Dev-only redirects and the static marketing page at <base>app/.
// Vite's SPA fallback would otherwise hijack the bare directory and return
// the React app index. Production is handled by nginx rewrites. Vite strips
// the configured base from req.url before middlewares see it, so the
// post-strip form (`/app`, `/app/`) is matched as well as the full one.
const marketingPagePlugin = (base: string): Plugin => {
  // `/plex` for base `/plex/`, '' at the root.
  const baseNoSlash = base.replace(/\/$/, '');
  return {
    name: 'serve-marketing-page',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        // Split on the FIRST '?' only. A query string may legally contain further
        // '?' characters (RFC 3986), and `split('?')[1]` would silently drop
        // everything past the second one — truncating exactly the OAuth callback
        // params the redirect below exists to preserve.
        const raw = req.url ?? '';
        const q = raw.indexOf('?');
        const url = q === -1 ? raw : raw.slice(0, q);
        const search = q === -1 ? '' : raw.slice(q + 1);
        // Redirect the bare base (/plex) to /plex/. Vite redirects `/` to the
        // base but not the base without its trailing slash, which 404s with a
        // "did you mean /plex/" hint. Production nginx handles this rewrite.
        // Preserve the query so OAuth callbacks landing on /plex?code=...
        // survive the redirect.
        if (baseNoSlash && url === baseNoSlash) {
          res.statusCode = 301;
          res.setHeader('Location', search ? `${base}?${search}` : base);
          res.end();
          return;
        }
        // Redirect bare <base>app → <base>app/ so the page's relative asset
        // paths (./styles.css, ./assets/...) resolve correctly. Mirrors the
        // production nginx 301.
        if (url === '/app' || url === `${baseNoSlash}/app`) {
          res.statusCode = 301;
          res.setHeader('Location', `${base}app/`);
          res.end();
          return;
        }
        if (url === '/app/' || url === `${baseNoSlash}/app/`) {
          const filePath = path.join(server.config.root, 'public/app/index.html');
          try {
            const content = fs.readFileSync(filePath);
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
            res.end(content);
            return;
          } catch {
            // fall through to default handler
          }
        }
        next();
      });
    },
  };
};

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // Read VITE_BASE_PATH from the process env or a .env file at the repo root.
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const base = normalizeBasePath(process.env.VITE_BASE_PATH ?? env.VITE_BASE_PATH);
  const proxy: Record<string, { target: string; changeOrigin: boolean; rewrite?: (p: string) => string }> = {
    '/api': {
      target: 'http://localhost:3001',
      changeOrigin: true,
    },
  };
  if (base !== '/') {
    // A few calls go through `<base>api/...` (appUrl('api/...')); strip the base.
    const baseNoSlash = base.replace(/\/$/, '');
    proxy[`${baseNoSlash}/api`] = {
      target: 'http://localhost:3001',
      changeOrigin: true,
      rewrite: (p) => p.slice(baseNoSlash.length),
    };
  }

  return {
  plugins: [react(), marketingPagePlugin(base)],
  base,
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
  server: {
    port: 3000,
    // IPv6 wildcard, not '0.0.0.0'. macOS resolves `localhost` to ::1 first, and
    // an IPv4-only bind makes http://localhost:3000 connection-refused in the
    // browser while 127.0.0.1 works. Node defaults ipv6Only:false, so '::'
    // accepts IPv4 too. The backend is dual-stack as well (Node's default when
    // listen() is called with no host). Note: passing --host 0.0.0.0 on the CLI
    // overrides this and reintroduces the bug.
    host: '::',
    open: false,
    headers: {
      'Service-Worker-Allowed': base
    },
    proxy,
  },
  build: {
    rollupOptions: {
      output: {
        // Add hash to filenames for cache busting
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash].[ext]',
        // Manual chunk splitting - vendor separation only (safer approach)
        manualChunks: (id) => {
          // Only split vendor libraries to avoid circular dependency issues
          if (id.includes('node_modules')) {
            // React and core dependencies
            if (id.includes('react') || id.includes('react-dom') || id.includes('react-router')) {
              return 'vendor-react';
            }
            // UI libraries
            if (id.includes('lucide-react') || id.includes('framer-motion')) {
              return 'vendor-ui';
            }
            // All other vendor code
            return 'vendor';
          }
          // Let Vite handle automatic code splitting for application code
          // to avoid circular dependency issues
        }
      }
    }
  },
  // Let Vite handle base path automatically for assets
  // Cache busting will be handled by the hash in filenames
};
});

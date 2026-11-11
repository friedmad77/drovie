import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

// Serve the static marketing page at /plex/app/ in dev.
// Vite's SPA fallback would otherwise hijack the bare directory and return
// the React app index. Production is handled by nginx rewrites. Vite strips
// the configured base (`/plex/`) from req.url before middlewares see it, so
// we match on `/app` and `/app/` (post-strip form).
const marketingPagePlugin = (): Plugin => ({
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
      // Redirect bare /plex → /plex/. Vite redirects `/` to the base but not
      // the base without its trailing slash, which 404s with a "did you mean
      // /plex/" hint. Production nginx handles this rewrite. Preserve the query
      // so OAuth callbacks landing on /plex?code=... survive the redirect.
      if (url === '/plex') {
        res.statusCode = 301;
        res.setHeader('Location', search ? `/plex/?${search}` : '/plex/');
        res.end();
        return;
      }
      // Redirect bare /plex/app → /plex/app/ so the page's relative asset
      // paths (./styles.css, ./assets/...) resolve correctly. Mirrors the
      // production nginx 301.
      if (url === '/app' || url === '/plex/app') {
        res.statusCode = 301;
        res.setHeader('Location', '/plex/app/');
        res.end();
        return;
      }
      if (url === '/app/' || url === '/plex/app/') {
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
});

// https://vitejs.dev/config/
export default defineConfig(() => ({
  plugins: [react(), marketingPagePlugin()],
  base: '/plex/',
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
      'Service-Worker-Allowed': '/plex/'
    },
    proxy: {
      '/plex/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/plex/, ''),
      },
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      }
    }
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
}));

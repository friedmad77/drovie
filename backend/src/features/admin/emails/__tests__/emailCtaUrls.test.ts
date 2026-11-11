/**
 * Regression: email CTA and asset URLs must not fuse the base URL onto the path.
 *
 * `appUrl` reaches the templates normalized *without* a trailing slash
 * (`http://example.com/plex`), so the old `${appUrl}tv/${mediaId}` rendered
 * as `http://example.com/plextv/123456` — the live bug in the "Review
 * Torrents" admin email. These tests render each template and assert on the URLs
 * that actually reach the recipient.
 */

import * as React from 'react';
// `@react-email/render` (what the Resend provider calls) reaches react-dom via a
// dynamic `import()`, which jest's CJS runtime refuses without
// --experimental-vm-modules. Rendering through react-dom/server directly — the
// same peer dependency it loads — exercises the identical component tree.
import { renderToStaticMarkup } from 'react-dom/server';
import { AdminRequestEmail } from '../AdminRequestEmail';
import { RequestRejectedEmail } from '../RequestRejectedEmail';
import { TorrentAvailableAdminEmail } from '../TorrentAvailableAdminEmail';
import { NewsletterEmail } from '../NewsletterEmail';
import { joinUrl } from '../urls';

const BASE = 'http://example.com/plex';
const BANNER = `${BASE}/static/images/logos/daves-plex-banner.png`;

type AnyProps = Record<string, unknown>;

const renderTemplate = (Template: unknown, props: AnyProps): string =>
  renderToStaticMarkup(
    // Cast through unknown: two @types/react copies are resolvable here (the
    // root workspace's and backend's), and their ReactNode types differ.
    React.createElement(Template as React.ComponentType<AnyProps>, props) as unknown as Parameters<typeof renderToStaticMarkup>[0]
  );

const mediaProps: AnyProps = {
  appUrl: BASE,
  requestId: 42,
  mediaId: 123456,
  mediaTitle: 'The Matrix',
  mediaTypeLower: 'movie',
  requesterName: 'Dave',
  requesterEmail: 'alice@example.com',
  adminName: 'Admin',
  torrentCount: 3,
};

describe('joinUrl', () => {
  it('inserts exactly one separator regardless of stray slashes', () => {
    expect(joinUrl(BASE, 'tv', 123)).toBe('http://example.com/plex/tv/123');
    expect(joinUrl(`${BASE}/`, 'tv', 123)).toBe('http://example.com/plex/tv/123');
    expect(joinUrl(`${BASE}//`, '/tv/', 123)).toBe('http://example.com/plex/tv/123');
    expect(joinUrl(BASE, 'static/images/logos/daves-plex-banner.png')).toBe(BANNER);
  });

  it('returns the bare base when there is no path', () => {
    expect(joinUrl(`${BASE}/`)).toBe(BASE);
  });

  it('skips empty segments instead of emitting a double slash', () => {
    expect(joinUrl(BASE, '', undefined, 'tv', 7)).toBe('http://example.com/plex/tv/7');
  });
});

describe.each([
  ['AdminRequestEmail', AdminRequestEmail],
  ['TorrentAvailableAdminEmail', TorrentAvailableAdminEmail],
  ['RequestRejectedEmail', RequestRejectedEmail],
])('%s', (_name, Template) => {
  it('links a movie at /plex/movie/:id', () => {
    const html = renderTemplate(Template, { ...mediaProps, mediaType: 'Movie' });
    expect(html).toContain(`${BASE}/movie/123456`);
    expect(html).not.toContain('/plexmovie/');
  });

  it('links a TV show at /plex/tv/:id', () => {
    const html = renderTemplate(Template, {
      ...mediaProps,
      mediaType: 'TV Show',
      mediaTypeLower: 'TV show',
    });
    expect(html).toContain(`${BASE}/tv/123456`);
    expect(html).not.toContain('/plextv/');
  });

  it('points the footer banner at /plex/static/...', () => {
    const html = renderTemplate(Template, { ...mediaProps, mediaType: 'Movie' });
    expect(html).toContain(BANNER);
  });
});

describe('NewsletterEmail', () => {
  const newsletterProps: AnyProps = {
    recipientName: 'Dave',
    dateRange: 'Sep 1 - Sep 3',
    recentMovies: [],
    recentTVShows: [],
    discoverHighlights: [
      { id: 789, title: 'Dune', mediaType: 'movie', overview: '', voteAverage: 8 },
      { id: 790, title: 'Severance', mediaType: 'tv', overview: '', voteAverage: 8.5 },
    ],
    isAppUser: true,
    pendingRequestCount: 2,
    appUrl: BASE,
    unsubscribeUrl: `${BASE}/api/newsletter/unsubscribe/token`,
  };

  it('links highlights and the requests CTA at routes that exist', () => {
    const html = renderTemplate(NewsletterEmail, newsletterProps);

    expect(html).toContain(`${BASE}/movie/789`);
    expect(html).toContain(`${BASE}/tv/790`);
    // `/requests` is not a route in src/App.tsx; `/request-history` is.
    expect(html).toContain(`${BASE}/request-history`);
    expect(html).not.toContain('/plexrequests');
    expect(html).not.toContain('/plextv/');
    expect(html).not.toContain('/plexmovie/');
  });

  it('points the footer banner at /plex/static/...', () => {
    const html = renderTemplate(NewsletterEmail, newsletterProps);
    expect(html).toContain(BANNER);
  });
});

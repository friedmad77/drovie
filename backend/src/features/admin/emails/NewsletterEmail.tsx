/**
 * Newsletter Email Template
 *
 * Periodic newsletter featuring recently added content, discover highlights,
 * and app promotion. Uses a rich visual design with inline poster images.
 *
 * IMPORTANT: This template uses raw HTML bgcolor attributes for Gmail iOS compatibility.
 * Gmail iOS ignores CSS background-color but respects HTML bgcolor attributes.
 */

import {
  Html,
  Head,
  Body,
  Container,
  Text,
  Link,
  Img,
  Heading,
} from '@react-email/components';
import * as styles from './styles';
import { joinUrl } from './urls';

// ============================================
// Types
// ============================================

export interface NewsletterMovie {
  id: number;
  title: string;
  year: number;
  posterUrl: string | null;
  plexUrl: string | null;
  addedAt: Date;
  rating?: number;
  ratingType?: 'rt_critics' | 'rt_audience' | 'tmdb';
  contentRating?: string;  // e.g., PG-13, R, TV-MA
}

export interface NewsletterTVShow {
  id: string;
  title: string;           // Show title
  year: number;            // Show year
  posterUrl: string | null;
  plexUrl: string | null;
  addedAt: Date;
  seasonNumber: number;    // Season number (e.g., 1, 2, 3)
  episodeRange: string;    // e.g., "E1-5" or "E1, E3, E7" or "Complete"
  summary: string;         // e.g., "S1 E1-5" or "S2 Complete"
  rating?: number;
  ratingType?: 'tmdb';
  contentRating?: string;  // e.g., TV-MA, TV-14, TV-PG
}

export interface NewsletterHighlight {
  id: number;
  title: string;
  year: number | null;
  posterUrl: string | null;
  rating: number;
  ratingType?: 'rt_critics' | 'rt_audience' | 'tmdb';
  mediaType: 'movie' | 'tv';
  contentRating?: string;  // e.g., PG-13, R, TV-MA
}

export interface NewsletterEmailProps {
  recipientName: string;
  dateRange: string;
  recentMovies: NewsletterMovie[];
  recentTVShows: NewsletterTVShow[];
  discoverHighlights: NewsletterHighlight[];
  isAppUser: boolean;
  pendingRequestCount?: number;
  appUrl: string;
  unsubscribeUrl?: string;  // Token-based unsubscribe URL for non-app users
}

// ============================================
// Constants
// ============================================

// Gmail iOS dark mode inverts colors darker than ~#222222 to white.
// Using slightly lighter colors prevents this inversion while still looking dark.
const DARK_BG = '#3d3d3d';      // Was #1a1a1a - Gmail-safe dark gray
const DARKER_BG = '#2d2d2d';    // Was #0d0d0d - Gmail-safe darker gray
const CARD_BG = '#4d4d4d';      // Was #252525 - Gmail-safe card background
const PLEX_ORANGE = '#e5a00d';
// Transparent 1x1 pixel as fallback for missing posters
const PLACEHOLDER_POSTER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const ITEMS_PER_ROW = 4;

// Rating colors for emoji-based display
const RATING_COLORS = {
  rt_fresh: '#FA320A',      // RT red tomato for fresh scores
  rt_rotten: '#0AC855',     // RT green splat for rotten scores
  tmdb: '#e5a00d',          // TMDB uses Plex orange for consistency
};

// ============================================
// Helper Functions
// ============================================

/**
 * Chunk an array into rows of specified size
 */
function chunkArray<T>(array: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < array.length; i += size) {
    chunks.push(array.slice(i, i + size));
  }
  return chunks;
}

// ============================================
// Custom Styles
// ============================================

const newsletterStyles = {
  heroTitle: {
    color: '#ffffff',
    fontSize: '28px',
    fontWeight: 700,
    margin: '0 0 8px 0',
    lineHeight: 1.3,
  },
  heroSubtitle: {
    color: PLEX_ORANGE,
    fontSize: '16px',
    fontWeight: 500,
    margin: 0,
  },
  sectionHeader: {
    color: PLEX_ORANGE,
    fontSize: '14px',
    fontWeight: 600,
    textTransform: 'uppercase' as const,
    letterSpacing: '1px',
    margin: '0 0 16px 0',
    paddingBottom: '8px',
    borderBottom: '1px solid #333333',
  },
  posterImage: {
    width: '120px',
    height: 'auto',
    borderRadius: '8px',
    backgroundColor: CARD_BG,
    display: 'block',
  },
  posterTitle: {
    color: '#ffffff',
    fontSize: '13px',
    fontWeight: 500,
    margin: '8px 0 2px 0',
    lineHeight: 1.3,
    whiteSpace: 'nowrap' as const,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    maxWidth: '120px',
    display: 'block',
  },
  posterYear: {
    color: '#888888',
    fontSize: '12px',
    margin: 0,
  },
  promoHeader: {
    color: PLEX_ORANGE,
    fontSize: '13px',
    fontWeight: 600,
    textTransform: 'uppercase' as const,
    letterSpacing: '1px',
    margin: '0 0 12px 0',
  },
  promoText: {
    color: '#cccccc',
    fontSize: '14px',
    lineHeight: 1.6,
    margin: '0 0 16px 0',
  },
  promoButton: {
    display: 'inline-block',
    backgroundColor: PLEX_ORANGE,
    color: '#ffffff',
    padding: '12px 24px',
    textDecoration: 'none',
    borderRadius: '8px',
    fontWeight: 600,
    fontSize: '13px',
  },
  viewAllLink: {
    display: 'block',
    textAlign: 'center' as const,
    marginTop: '16px',
  },
  viewAllButton: {
    color: PLEX_ORANGE,
    fontSize: '13px',
    textDecoration: 'none',
  },
};

// ============================================
// Helper Components
// ============================================

/**
 * Get rating display text with emoji indicator based on rating type
 * Uses emoji indicators for universal email client compatibility
 */
function formatRatingDisplay(
  rating: number | undefined,
  ratingType: 'rt_critics' | 'rt_audience' | 'tmdb' | undefined
): { text: string; color: string } | null {
  if (rating === undefined || ratingType === undefined) {
    return null;
  }

  if (ratingType === 'rt_critics') {
    // RT Critics: Use tomato emoji, show as percentage
    // Fresh ≥ 60%, Certified Fresh ≥ 75% - both show red, Rotten shows green splat
    const color = rating >= 60 ? RATING_COLORS.rt_fresh : RATING_COLORS.rt_rotten;
    return { text: `🍅 ${Math.round(rating)}%`, color };
  } else if (ratingType === 'rt_audience') {
    // RT Audience: Use popcorn emoji
    return { text: `🍿 ${Math.round(rating)}%`, color: RATING_COLORS.rt_fresh };
  } else {
    // TMDB: Use star emoji, show as percentage to match the app
    // Rating is already stored as 0-100 (percentage)
    return { text: `⭐ ${Math.round(rating)}%`, color: RATING_COLORS.tmdb };
  }
}

// Poster card component for movies and TV shows
function PosterCard({
  posterUrl,
  title,
  subtitle,
  linkUrl,
  rating,
  ratingType,
  contentRating,
}: {
  posterUrl: string | null;
  title: string;
  subtitle: string;
  linkUrl?: string | null;
  rating?: number;
  ratingType?: 'rt_critics' | 'rt_audience' | 'tmdb';
  contentRating?: string;
}) {
  const imgElement = (
    <Img
      src={posterUrl || PLACEHOLDER_POSTER}
      alt={title}
      width="120"
      height="180"
      style={newsletterStyles.posterImage}
    />
  );

  const ratingDisplay = formatRatingDisplay(rating, ratingType);

  return (
    <>
      {linkUrl ? <Link href={linkUrl}>{imgElement}</Link> : imgElement}
      <Text style={newsletterStyles.posterTitle}>{title}</Text>
      <Text style={newsletterStyles.posterYear}>
        <span style={{ verticalAlign: 'middle' }}>{subtitle}</span>
        {contentRating && (
          <span style={{
            marginLeft: '6px',
            padding: '2px 5px',
            backgroundColor: '#555555',
            color: '#ffffff',
            fontSize: '10px',
            fontWeight: 600,
            borderRadius: '3px',
            verticalAlign: 'middle',
            display: 'inline-block',
            lineHeight: '1',
          }}>
            {contentRating}
          </span>
        )}
        {ratingDisplay && (
          <span style={{ marginLeft: '6px', color: ratingDisplay.color, fontWeight: 600, verticalAlign: 'middle' }}>
            {ratingDisplay.text}
          </span>
        )}
      </Text>
    </>
  );
}

// ============================================
// Email Component
// ============================================

export function NewsletterEmail({
  recipientName,
  dateRange,
  recentMovies,
  recentTVShows,
  discoverHighlights,
  isAppUser,
  pendingRequestCount = 0,
  appUrl,
  unsubscribeUrl,
}: NewsletterEmailProps) {
  const hasRecentMovies = recentMovies.length > 0;
  const hasRecentTVShows = recentTVShows.length > 0;
  const hasHighlights = discoverHighlights.length > 0;
  const hasAnyContent = hasRecentMovies || hasRecentTVShows;

  // Chunk content into rows of 4 for dynamic rendering
  // The service already limits the data based on settings, so we render all items received
  const movieRows = chunkArray(recentMovies, ITEMS_PER_ROW);
  const tvShowRows = chunkArray(recentTVShows, ITEMS_PER_ROW);
  const highlightRows = chunkArray(discoverHighlights, ITEMS_PER_ROW);

  // Gmail dark mode prevention CSS
  const darkModePreventionCss = `
    /* Prevent Gmail from applying auto-dark mode */
    :root {
      color-scheme: light only;
      supported-color-schemes: light only;
    }

    /* Gmail-specific dark mode prevention */
    u + .body {
      color-scheme: light only;
    }

    /* Reinforce our dark colors */
    .dark-bg { background-color: ${DARK_BG} !important; }
    .darker-bg { background-color: ${DARKER_BG} !important; }
    .card-bg { background-color: ${CARD_BG} !important; }

    ${styles.darkModeCss}
  `;

  return (
    <Html lang="en">
      <Head>
        {/* Tell email clients not to apply dark mode - we're already dark */}
        <meta name="color-scheme" content="light only" />
        <meta name="supported-color-schemes" content="light only" />
        <style>{darkModePreventionCss}</style>
      </Head>
      <Body className="body darker-bg" style={{ ...styles.body, backgroundColor: DARKER_BG, margin: 0, padding: 0 }}>
        {/* Outer wrapper table for full-width dark background */}
        <table role="presentation" width="100%" cellPadding="0" cellSpacing="0" bgcolor={DARKER_BG} className="darker-bg" style={{ backgroundColor: DARKER_BG }}>
          <tr>
            {/* @ts-expect-error bgcolor is a legacy HTML attribute for email compatibility */}
            <td align="center" bgcolor={DARKER_BG} className="darker-bg" style={{ padding: '24px 12px', backgroundColor: DARKER_BG }}>
              <Container style={styles.container}>
                {/* Main card wrapper */}
                <table role="presentation" width="100%" cellPadding="0" cellSpacing="0" bgcolor={DARK_BG} className="dark-bg" style={{ backgroundColor: DARK_BG }}>
                  <tr>
                    {/* @ts-expect-error bgcolor is a legacy HTML attribute for email compatibility */}
                    <td bgcolor={DARK_BG} className="dark-bg" style={{ backgroundColor: DARK_BG }}>

                      {/* ===== HERO SECTION ===== */}
                      <table role="presentation" width="100%" cellPadding="0" cellSpacing="0" bgcolor={DARK_BG} style={{ backgroundColor: DARK_BG, borderBottom: `3px solid ${PLEX_ORANGE}` }}>
                        <tr>
                          {/* @ts-expect-error bgcolor is a legacy HTML attribute for email compatibility */}
                          <td bgcolor={DARK_BG} style={{ padding: '40px 24px', textAlign: 'center', backgroundColor: DARK_BG }}>
                            <Img
                              src={joinUrl(appUrl, 'static/images/logos/daves-plex-banner.png')}
                              alt="Plex Server"
                              style={{ maxHeight: '40px', margin: '0 auto 16px auto', display: 'block' }}
                            />
                            <Heading as="h1" style={newsletterStyles.heroTitle}>
                              What's New on Plex
                            </Heading>
                            <Text style={newsletterStyles.heroSubtitle}>{dateRange}</Text>
                          </td>
                        </tr>
                      </table>

                      {/* ===== CONTENT SECTION ===== */}
                      <table role="presentation" width="100%" cellPadding="0" cellSpacing="0" bgcolor={DARK_BG} style={{ backgroundColor: DARK_BG }}>
                        <tr>
                          {/* @ts-expect-error bgcolor is a legacy HTML attribute for email compatibility */}
                          <td bgcolor={DARK_BG} style={{ padding: '32px 24px', backgroundColor: DARK_BG }}>

                            {/* Greeting */}
                            <Text style={{ ...styles.greeting, color: '#ffffff' }}>
                              Hi {recipientName},
                            </Text>

                            <Text style={{ ...styles.paragraph, color: '#cccccc' }}>
                              {hasAnyContent
                                ? "Here's what's been added to Plex this week!"
                                : 'No new content was added this week, but check out these highlights you might enjoy!'}
                            </Text>

                            {/* ===== RECENTLY ADDED MOVIES ===== */}
                            {hasRecentMovies && (
                              <table role="presentation" width="100%" cellPadding="0" cellSpacing="0" bgcolor={DARK_BG} style={{ marginBottom: '32px', backgroundColor: DARK_BG }}>
                                <tr>
                                  {/* @ts-expect-error bgcolor is a legacy HTML attribute for email compatibility */}
                                  <td bgcolor={DARK_BG} style={{ backgroundColor: DARK_BG }}>
                                    <Text style={newsletterStyles.sectionHeader}>
                                      🎬 Recently Added Movies
                                    </Text>

                                    {/* Dynamically render rows of 4 movies each */}
                                    {movieRows.map((row, rowIndex) => (
                                      <table key={`movie-row-${rowIndex}`} role="presentation" cellPadding="0" cellSpacing="0" bgcolor={DARK_BG} style={{ marginTop: rowIndex > 0 ? '12px' : '0', backgroundColor: DARK_BG }}>
                                        <tr>
                                          {row.map((movie, index) => (
                                            /* @ts-expect-error bgcolor is a legacy HTML attribute for email compatibility */
                                            <td key={movie.id || index} bgcolor={DARK_BG} style={{ padding: '0 8px', verticalAlign: 'top', backgroundColor: DARK_BG }} width="120">
                                              <PosterCard
                                                posterUrl={movie.posterUrl}
                                                title={movie.title}
                                                subtitle={String(movie.year)}
                                                linkUrl={movie.plexUrl}
                                                rating={movie.rating}
                                                ratingType={movie.ratingType}
                                                contentRating={movie.contentRating}
                                              />
                                            </td>
                                          ))}
                                        </tr>
                                      </table>
                                    ))}
                                  </td>
                                </tr>
                              </table>
                            )}

                            {/* ===== RECENTLY ADDED TV SHOWS ===== */}
                            {hasRecentTVShows && (
                              <table role="presentation" width="100%" cellPadding="0" cellSpacing="0" bgcolor={DARK_BG} style={{ marginBottom: '32px', backgroundColor: DARK_BG }}>
                                <tr>
                                  {/* @ts-expect-error bgcolor is a legacy HTML attribute for email compatibility */}
                                  <td bgcolor={DARK_BG} style={{ backgroundColor: DARK_BG }}>
                                    <Text style={newsletterStyles.sectionHeader}>
                                      📺 Recently Added TV Shows
                                    </Text>

                                    {/* Dynamically render rows of 4 TV shows each */}
                                    {tvShowRows.map((row, rowIndex) => (
                                      <table key={`tv-row-${rowIndex}`} role="presentation" cellPadding="0" cellSpacing="0" bgcolor={DARK_BG} style={{ marginTop: rowIndex > 0 ? '12px' : '0', backgroundColor: DARK_BG }}>
                                        <tr>
                                          {row.map((show, index) => (
                                            /* @ts-expect-error bgcolor is a legacy HTML attribute for email compatibility */
                                            <td key={show.id || index} bgcolor={DARK_BG} style={{ padding: '0 8px', verticalAlign: 'top', backgroundColor: DARK_BG }} width="120">
                                              <PosterCard
                                                posterUrl={show.posterUrl}
                                                title={show.title}
                                                subtitle={show.summary}
                                                linkUrl={show.plexUrl}
                                                rating={show.rating}
                                                ratingType={show.ratingType}
                                                contentRating={show.contentRating}
                                              />
                                            </td>
                                          ))}
                                        </tr>
                                      </table>
                                    ))}
                                  </td>
                                </tr>
                              </table>
                            )}

                            {/* ===== DISCOVER HIGHLIGHTS ===== */}
                            {hasHighlights && (
                              <table role="presentation" width="100%" cellPadding="0" cellSpacing="0" bgcolor={DARK_BG} style={{ marginBottom: '24px', backgroundColor: DARK_BG }}>
                                <tr>
                                  {/* @ts-expect-error bgcolor is a legacy HTML attribute for email compatibility */}
                                  <td bgcolor={DARK_BG} style={{ backgroundColor: DARK_BG }}>
                                    <Text style={newsletterStyles.sectionHeader}>
                                      ✨ Discover Highlights
                                    </Text>
                                    <Text style={{ ...styles.paragraph, fontSize: '13px', marginBottom: '16px', color: '#888888' }}>
                                      Top picks you might have missed – request them on the app!
                                    </Text>

                                    {/* Dynamically render rows of 4 highlights each */}
                                    {highlightRows.map((row, rowIndex) => (
                                      <table key={`highlight-row-${rowIndex}`} role="presentation" cellPadding="0" cellSpacing="0" bgcolor={DARK_BG} style={{ marginTop: rowIndex > 0 ? '12px' : '0', backgroundColor: DARK_BG }}>
                                        <tr>
                                          {row.map((highlight, index) => {
                                            const detailPath = highlight.mediaType === 'tv' ? 'tv' : 'movie';
                                            const ratingDisplay = formatRatingDisplay(highlight.rating, highlight.ratingType);
                                            return (
                                              /* @ts-expect-error bgcolor is a legacy HTML attribute for email compatibility */
                                              <td key={highlight.id || index} bgcolor={DARK_BG} style={{ padding: '0 8px', verticalAlign: 'top', backgroundColor: DARK_BG }} width="120">
                                                <Link href={joinUrl(appUrl, detailPath, highlight.id)} style={{ textDecoration: 'none' }}>
                                                  <Img
                                                    src={highlight.posterUrl || PLACEHOLDER_POSTER}
                                                    alt={highlight.title}
                                                    width="120"
                                                    height="180"
                                                    style={newsletterStyles.posterImage}
                                                  />
                                                  <Text style={newsletterStyles.posterTitle}>{highlight.title}</Text>
                                                  <Text style={{ ...newsletterStyles.posterYear }}>
                                                    {highlight.contentRating && (
                                                      <span style={{
                                                        padding: '1px 4px',
                                                        backgroundColor: '#555555',
                                                        color: '#ffffff',
                                                        fontSize: '10px',
                                                        fontWeight: 600,
                                                        borderRadius: '3px',
                                                        marginRight: '6px',
                                                      }}>
                                                        {highlight.contentRating}
                                                      </span>
                                                    )}
                                                    <span style={{ color: ratingDisplay?.color || PLEX_ORANGE, fontWeight: 600 }}>
                                                      {ratingDisplay?.text || `⭐ ${highlight.rating}%`}
                                                    </span>
                                                  </Text>
                                                </Link>
                                              </td>
                                            );
                                          })}
                                        </tr>
                                      </table>
                                    ))}
                                  </td>
                                </tr>
                              </table>
                            )}

                            {/* ===== PROMO SECTION ===== */}
                            <table role="presentation" width="100%" cellPadding="0" cellSpacing="0" bgcolor={CARD_BG} style={{ backgroundColor: CARD_BG, borderRadius: '12px', borderLeft: `4px solid ${PLEX_ORANGE}`, marginTop: '24px' }}>
                              <tr>
                                {/* @ts-expect-error bgcolor is a legacy HTML attribute for email compatibility */}
                                <td bgcolor={CARD_BG} style={{ padding: '24px', textAlign: 'center', backgroundColor: CARD_BG }}>
                                  <Text style={newsletterStyles.promoHeader}>
                                    {isAppUser ? '🎬 Your Requests' : '🎬 Request Content'}
                                  </Text>
                                  <Text style={newsletterStyles.promoText}>
                                    {isAppUser
                                      ? pendingRequestCount > 0
                                        ? `You have ${pendingRequestCount} pending request${pendingRequestCount > 1 ? 's' : ''} being processed.`
                                        : 'All your requests have been fulfilled! Ready to discover something new?'
                                      : "Can't find what you're looking for? Request movies and TV shows directly through the app!"}
                                  </Text>
                                  <Link
                                    href={isAppUser ? joinUrl(appUrl, 'request-history') : appUrl}
                                    style={newsletterStyles.promoButton}
                                  >
                                    {isAppUser ? 'View Your Requests' : 'Get Started'}
                                  </Link>
                                </td>
                              </tr>
                            </table>

                          </td>
                        </tr>
                      </table>

                      {/* ===== FOOTER ===== */}
                      <table role="presentation" width="100%" cellPadding="0" cellSpacing="0" bgcolor={DARKER_BG} style={{ backgroundColor: DARKER_BG, borderTop: '1px solid #333333' }}>
                        <tr>
                          {/* @ts-expect-error bgcolor is a legacy HTML attribute for email compatibility */}
                          <td bgcolor={DARKER_BG} style={{ padding: '24px', textAlign: 'center', backgroundColor: DARKER_BG }}>
                            <Link href={appUrl}>
                              <Img
                                src={joinUrl(appUrl, 'static/images/logos/daves-plex-banner.png')}
                                alt="Plex Server"
                                style={{ ...styles.footerLogo, opacity: 0.7 }}
                              />
                            </Link>
                            <Text style={{ ...styles.footerText, marginTop: '12px', color: '#555555' }}>
                              This newsletter was sent to you because you're a member of this Plex Server.
                            </Text>
                            {unsubscribeUrl && (
                              <Text style={{ ...styles.footerText, marginTop: '8px', color: '#444444', fontSize: '11px' }}>
                                <Link href={unsubscribeUrl} style={{ color: '#666666', textDecoration: 'underline' }}>
                                  Unsubscribe from newsletter
                                </Link>
                              </Text>
                            )}
                          </td>
                        </tr>
                      </table>

                    </td>
                  </tr>
                </table>
              </Container>
            </td>
          </tr>
        </table>
      </Body>
    </Html>
  );
}

// Default export for Resend
export default NewsletterEmail;

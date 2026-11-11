/**
 * Admin Torrent Available Email Template
 *
 * Sent to admins when torrents become available for a previously unavailable request.
 * Features a cinematic hero header with green "available" accent and purple admin CTA.
 */

import {
  Html,
  Head,
  Body,
  Container,
  Section,
  Text,
  Link,
  Img,
  Heading,
} from '@react-email/components';
import { TorrentAvailableAdminEmailProps } from './types';
import * as styles from './styles';
import { colors } from './styles';
import { joinUrl } from './urls';

export function TorrentAvailableAdminEmail({
  appUrl,
  requestId,
  mediaId,
  adminName,
  requesterName,
  requesterEmail,
  mediaTitle,
  mediaType,
  mediaTypeLower,
  mediaYear,
  mediaRuntime,
  mediaOverview,
  mediaGenres,
  mediaDetails,
  mediaBackground,
  mediaClearLogo,
  torrentCount,
  torrentHealthScore,
  torrentBestQuality,
  torrentBestSeeders,
  torrentBestSize,
  torrentBestSource,
}: TorrentAvailableAdminEmailProps) {
  // Construct media details URL based on type (Movie -> /movie/:id, TV Show -> /tv/:id)
  const mediaDetailsUrl = joinUrl(appUrl, mediaType === 'Movie' ? 'movie' : 'tv', mediaId);

  // Get health status text and color based on score (0-100)
  const getHealthStatus = (score: number | undefined) => {
    if (score === undefined) return { text: 'Unknown', color: colors.textMuted };
    if (score >= 80) return { text: 'Excellent', color: colors.accentGreen };
    if (score >= 60) return { text: 'Good', color: colors.accentGreen };
    if (score >= 40) return { text: 'Fair', color: colors.accent };
    if (score >= 20) return { text: 'Poor', color: colors.accentRed };
    return { text: 'Very Poor', color: colors.accentRed };
  };

  // Get quality badge color
  const getQualityColor = (quality: string | undefined) => {
    if (!quality) return colors.textMuted;
    const q = quality.toLowerCase();
    if (q.includes('2160') || q.includes('4k') || q.includes('uhd')) return '#a855f7'; // Purple for 4K
    if (q.includes('1080')) return colors.accentGreen; // Green for 1080p
    if (q.includes('720')) return colors.accent; // Orange for 720p
    return colors.textMuted;
  };

  // Get seeder count color
  const getSeederColor = (seeders: number | undefined) => {
    if (seeders === undefined || seeders === 0) return colors.accentRed;
    if (seeders >= 50) return colors.accentGreen;
    if (seeders >= 10) return colors.accentGreen;
    if (seeders >= 3) return colors.accent;
    return colors.accentRed;
  };

  const healthStatus = getHealthStatus(torrentHealthScore);
  const qualityColor = getQualityColor(torrentBestQuality);
  const seederColor = getSeederColor(torrentBestSeeders);

  return (
    <Html lang="en">
      <Head>
        <style>{styles.darkModeCss}</style>
      </Head>
      <Body className="email-body" style={styles.body}>
        <table
          role="presentation"
          width="100%"
          cellPadding="0"
          cellSpacing="0"
          style={{ width: '100%', backgroundColor: colors.background }}
          bgcolor={colors.background}
        >
          <tr>
            <td align="center" style={{ padding: '24px 12px' }}>
              <Container className="email-container" style={styles.container}>
                <Section className="email-card email-card-bg" style={styles.card}>

            {/* Hero Header with Background Image */}
            <Section
              style={{
                ...styles.heroSection,
                backgroundImage: mediaBackground ? `url('${mediaBackground}')` : undefined,
              }}
            >
              {/* Table-based layout for email-compatible vertical alignment */}
              <table width="100%" cellPadding="0" cellSpacing="0" style={{ height: '220px' }}>
                <tr>
                  <td
                    className="email-hero-gradient"
                    style={{
                      ...styles.heroGradient,
                      verticalAlign: 'bottom',
                      textAlign: 'center',
                      padding: '0 20px 20px 20px',
                    }}
                  >
                    {/* Conditional ClearLogo or Text Title */}
                    {mediaClearLogo ? (
                      <Img
                        src={mediaClearLogo}
                        alt={mediaTitle}
                        style={styles.heroClearLogo}
                      />
                    ) : (
                      <Heading as="h1" style={styles.heroTitle}>
                        {mediaTitle}
                      </Heading>
                    )}
                  </td>
                </tr>
              </table>
            </Section>

            {/* Content Section */}
            <Section className="email-content email-card-bg" style={styles.contentSection}>

              {/* Greeting */}
              <Text className="email-text-primary" style={styles.greeting}>
                Hi {adminName},
              </Text>

              <Text className="email-text-secondary" style={styles.paragraph}>
                Great news! Torrents are now available for a requested {mediaTypeLower} that was previously unavailable.
              </Text>

              {/* Torrent Availability Hero Card - Green success theme */}
              <Section
                className="email-availability-card"
                style={{
                  ...styles.availabilityCard,
                  marginBottom: '24px',
                }}
              >
                <Text style={styles.availabilityHeader}>
                  ✓ Torrents Now Available
                </Text>

                <Text className="email-text-secondary" style={styles.availabilityText}>
                  Found {torrentCount} source{torrentCount !== 1 ? 's' : ''} ready for download.
                </Text>

                {/* Torrent Scoring Details - 2x2 Grid */}
                <table width="100%" cellPadding="0" cellSpacing="0" style={{ marginTop: '16px' }}>
                  <tr>
                    {/* Health Score */}
                    <td style={{ width: '50%', paddingRight: '12px', paddingBottom: '12px', verticalAlign: 'top' }}>
                      <Text className="email-text-muted" style={{ ...styles.availabilityStat, margin: 0 }}>
                        <span style={{ color: colors.textMuted, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block', marginBottom: '4px' }}>
                          Availability
                        </span>
                        <span style={{ color: healthStatus.color, fontSize: '16px', fontWeight: 600 }}>
                          {healthStatus.text}
                        </span>
                        {torrentHealthScore !== undefined && (
                          <span style={{ color: colors.textMuted, fontSize: '12px', marginLeft: '4px' }}>
                            ({torrentHealthScore}/100)
                          </span>
                        )}
                      </Text>
                    </td>

                    {/* Best Quality */}
                    {torrentBestQuality && (
                      <td style={{ width: '50%', paddingLeft: '12px', paddingBottom: '12px', verticalAlign: 'top' }}>
                        <Text className="email-text-muted" style={{ ...styles.availabilityStat, margin: 0 }}>
                          <span style={{ color: colors.textMuted, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block', marginBottom: '4px' }}>
                            Best Quality
                          </span>
                          <span style={{ color: qualityColor, fontSize: '16px', fontWeight: 600 }}>
                            {torrentBestQuality}
                          </span>
                        </Text>
                      </td>
                    )}
                  </tr>
                  <tr>
                    {/* Seeders */}
                    {torrentBestSeeders !== undefined && (
                      <td style={{ width: '50%', paddingRight: '12px', verticalAlign: 'top' }}>
                        <Text className="email-text-muted" style={{ ...styles.availabilityStat, margin: 0 }}>
                          <span style={{ color: colors.textMuted, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block', marginBottom: '4px' }}>
                            Top Seeders
                          </span>
                          <span style={{ color: seederColor, fontSize: '16px', fontWeight: 600 }}>
                            {torrentBestSeeders}
                          </span>
                        </Text>
                      </td>
                    )}

                    {/* Source/Size */}
                    {(torrentBestSource || torrentBestSize) && (
                      <td style={{ width: '50%', paddingLeft: '12px', verticalAlign: 'top' }}>
                        <Text className="email-text-muted" style={{ ...styles.availabilityStat, margin: 0 }}>
                          <span style={{ color: colors.textMuted, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block', marginBottom: '4px' }}>
                            {torrentBestSource ? 'Source' : 'Size'}
                          </span>
                          <span style={{ color: colors.textSecondary, fontSize: '16px', fontWeight: 600 }}>
                            {torrentBestSource || torrentBestSize}
                          </span>
                        </Text>
                      </td>
                    )}
                  </tr>
                </table>
              </Section>

              {/* Requester Info Card - Purple theme */}
              <Section
                className="email-info-card"
                style={{
                  ...styles.infoCard,
                  borderLeft: `4px solid ${colors.accentPurple}`,
                }}
              >
                <Text style={{ ...styles.infoCardHeader, color: colors.accentPurple }}>
                  Requested by
                </Text>
                <Text className="email-text-secondary" style={{ ...styles.infoCardText, marginBottom: 0 }}>
                  {requesterName}
                  <br />
                  <span style={{ color: colors.textMuted, fontSize: '13px' }}>
                    {requesterEmail}
                  </span>
                </Text>
              </Section>

              {/* About this Media Card */}
              <Section className="email-info-card" style={styles.infoCard}>
                <Text style={styles.infoCardHeader}>
                  About this {mediaType}
                </Text>

                {mediaOverview && (
                  <Text className="email-text-secondary" style={styles.infoCardText}>
                    {mediaOverview}
                  </Text>
                )}

                {(mediaYear || mediaRuntime) && (
                  <Text className="email-text-muted" style={styles.infoCardMeta}>
                    {mediaYear && (
                      <>
                        <span style={styles.infoCardLabel}>Year:</span> {mediaYear}
                      </>
                    )}
                    {mediaYear && mediaRuntime && ' • '}
                    {mediaRuntime && (
                      <>
                        <span style={styles.infoCardLabel}>Runtime:</span> {mediaRuntime}
                      </>
                    )}
                  </Text>
                )}

                {mediaGenres && (
                  <Text className="email-text-muted" style={{ ...styles.infoCardMeta, marginBottom: mediaDetails ? '8px' : 0 }}>
                    <span style={styles.infoCardLabel}>Genres:</span> {mediaGenres}
                  </Text>
                )}

                {mediaDetails && (
                  <Text className="email-text-muted" style={{ ...styles.infoCardMeta, marginBottom: 0 }}>
                    <span style={styles.infoCardLabel}>Episodes:</span> {mediaDetails}
                  </Text>
                )}
              </Section>

              {/* Action Required Reminder */}
              <Section className="email-secondary-card" style={styles.secondaryCard}>
                <Text className="email-text-muted" style={styles.secondaryCardHeader}>
                  Action Required
                </Text>
                <Text className="email-text-secondary" style={styles.secondaryCardText}>
                  Please review the available torrents and initiate the download process.
                </Text>
              </Section>

              {/* CTA Button - Purple admin theme */}
              <Section style={styles.buttonContainer}>
                <Link href={mediaDetailsUrl} style={styles.adminButton}>
                  Review Torrents
                </Link>
              </Section>

            </Section>

            {/* Footer */}
            <Section className="email-footer" style={styles.footer}>
              <Text className="email-text-muted" style={styles.footerRequestId}>
                Request ID: {requestId}
              </Text>
              <Link href={appUrl}>
                <Img
                  src={joinUrl(appUrl, 'static/images/logos/daves-plex-banner.png')}
                  alt="Plex Server"
                  style={styles.footerLogo}
                />
              </Link>
            </Section>

                </Section>
              </Container>
            </td>
          </tr>
        </table>
      </Body>
    </Html>
  );
}

// Default export for Resend
export default TorrentAvailableAdminEmail;

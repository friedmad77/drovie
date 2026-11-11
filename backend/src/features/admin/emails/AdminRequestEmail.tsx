/**
 * Admin New Request Email Template
 *
 * Sent to admins when a new movie/TV show request is submitted.
 * Features a cinematic hero header with purple admin theme.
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
import { AdminRequestEmailProps } from './types';
import * as styles from './styles';
import { colors } from './styles';
import { joinUrl } from './urls';

export function AdminRequestEmail({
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
}: AdminRequestEmailProps) {
  // Determine if we have torrent availability info
  const hasTorrents = torrentCount !== undefined && torrentCount > 0;

  // Construct media details URL based on type (Movie → /movie/:id, TV Show → /tv/:id)
  const mediaDetailsUrl = joinUrl(appUrl, mediaType === 'Movie' ? 'movie' : 'tv', mediaId);

  // Get health status text and color based on score
  const getHealthStatus = (score: number | undefined) => {
    if (score === undefined) return { text: 'Unknown', color: colors.textMuted };
    if (score >= 80) return { text: 'Excellent', color: colors.accentGreen };
    if (score >= 60) return { text: 'Good', color: colors.accentGreen };
    if (score >= 40) return { text: 'Fair', color: colors.accent };
    if (score >= 20) return { text: 'Poor', color: colors.accentRed };
    return { text: 'Very Poor', color: colors.accentRed };
  };

  const healthStatus = getHealthStatus(torrentHealthScore);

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
                A new {mediaTypeLower} request has been submitted and needs your attention.
              </Text>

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

              {/* Torrent Availability Section */}
              {torrentCount !== undefined && (
                <Section style={hasTorrents ? styles.availabilityCard : styles.availabilityCardNoTorrents}>
                  <Text style={hasTorrents ? styles.availabilityHeader : styles.availabilityHeaderNoTorrents}>
                    {hasTorrents ? '✓ Available for Download' : 'Download Availability'}
                  </Text>

                  {hasTorrents ? (
                    <>
                      <Text style={styles.availabilityText}>
                        Found {torrentCount} source{torrentCount !== 1 ? 's' : ''} for this title.
                      </Text>

                      {/* Stats table for email compatibility */}
                      <table width="100%" cellPadding="0" cellSpacing="0">
                        <tr>
                          {torrentHealthScore !== undefined && (
                            <td style={{ paddingRight: '20px', verticalAlign: 'top' }}>
                              <Text style={styles.availabilityStat}>
                                <span style={{ ...styles.availabilityStatValue, color: healthStatus.color }}>
                                  Availability:
                                </span>{' '}
                                {healthStatus.text}
                              </Text>
                            </td>
                          )}
                          {torrentBestQuality && (
                            <td style={{ verticalAlign: 'top' }}>
                              <Text style={styles.availabilityStat}>
                                <span style={styles.availabilityStatValue}>Quality:</span>{' '}
                                {torrentBestQuality}
                              </Text>
                            </td>
                          )}
                        </tr>
                      </table>
                    </>
                  ) : (
                    <Text style={{ ...styles.availabilityText, marginBottom: 0 }}>
                      No sources found yet. This request may take longer to fulfill.
                    </Text>
                  )}
                </Section>
              )}

              {/* CTA Button - Purple admin theme */}
              <Section style={styles.buttonContainer}>
                <Link href={mediaDetailsUrl} style={styles.adminButton}>
                  Review Request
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
export default AdminRequestEmail;

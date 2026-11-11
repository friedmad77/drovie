/**
 * Request Acknowledgment Email Template
 *
 * Sent to users when their movie/TV show request is received.
 * Features a cinematic hero header with conditional clearLogo rendering.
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
import { RequestAckEmailProps } from './types';
import * as styles from './styles';
import { colors } from './styles';
import { joinUrl } from './urls';

export function RequestAckEmail({
  toName,
  appUrl,
  requestId,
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
}: RequestAckEmailProps) {
  // Determine if we have torrent availability info
  const hasTorrents = torrentCount !== undefined && torrentCount > 0;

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
                Hi {toName},
              </Text>

              <Text className="email-text-secondary" style={styles.paragraph}>
                We've received your request and will process it soon. You'll be notified when this {mediaTypeLower} becomes available on Plex.
              </Text>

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
                <Section
                  className={hasTorrents ? 'email-availability-card' : 'email-availability-card-no-torrents'}
                  style={hasTorrents ? styles.availabilityCard : styles.availabilityCardNoTorrents}
                >
                  <Text style={hasTorrents ? styles.availabilityHeader : styles.availabilityHeaderNoTorrents}>
                    {hasTorrents ? '✓ Available for Download' : 'Download Availability'}
                  </Text>

                  {hasTorrents ? (
                    <>
                      <Text className="email-text-secondary" style={styles.availabilityText}>
                        Great news! We found {torrentCount} source{torrentCount !== 1 ? 's' : ''} for this title.
                        Your request should be fulfilled quickly.
                      </Text>

                      {/* Stats table for email compatibility */}
                      <table width="100%" cellPadding="0" cellSpacing="0">
                        <tr>
                          {torrentHealthScore !== undefined && (
                            <td style={{ paddingRight: '20px', verticalAlign: 'top' }}>
                              <Text className="email-text-muted" style={styles.availabilityStat}>
                                <span style={{ ...styles.availabilityStatValue, color: healthStatus.color }}>
                                  Availability:
                                </span>{' '}
                                {healthStatus.text}
                              </Text>
                            </td>
                          )}
                          {torrentBestQuality && (
                            <td style={{ verticalAlign: 'top' }}>
                              <Text className="email-text-muted" style={styles.availabilityStat}>
                                <span style={styles.availabilityStatValue}>Quality:</span>{' '}
                                {torrentBestQuality}
                              </Text>
                            </td>
                          )}
                        </tr>
                      </table>
                    </>
                  ) : (
                    <Text className="email-text-secondary" style={{ ...styles.availabilityText, marginBottom: 0 }}>
                      No sources found yet. We'll keep searching and notify you when this title becomes available.
                    </Text>
                  )}
                </Section>
              )}

              {/* What's Next Section */}
              <Section className="email-secondary-card" style={styles.secondaryCard}>
                <Text className="email-text-muted" style={styles.secondaryCardHeader}>
                  What happens next?
                </Text>
                <Text className="email-text-secondary" style={styles.secondaryCardText}>
                  We'll search for this title and add it to Plex.<br />
                  You'll receive an email when it's ready to watch.
                </Text>
              </Section>

              {/* CTA Button */}
              <Section style={styles.buttonContainer}>
                <Link href={appUrl} style={styles.primaryButton}>
                  View Your Requests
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
export default RequestAckEmail;
